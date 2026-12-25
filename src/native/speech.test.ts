// #837: speech recognition in the browser and in the app, both simulated.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const flush = () => vi.advanceTimersByTimeAsync(0)
const handlers = () => ({ onListening: vi.fn(), onText: vi.fn(), onEnd: vi.fn() })
const hide = (state: 'hidden' | 'visible') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
  document.dispatchEvent(new Event('visibilitychange'))
}

const m = vi.hoisted(() => ({
  listeners: new Map<string, Set<(event: object) => void>>(),
  appState: [] as ((state: { isActive: boolean }) => void)[],
  recognition: {
    available: vi.fn(),
    isOnDeviceRecognitionAvailable: vi.fn(),
    checkPermissions: vi.fn(),
    requestPermissions: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    addListener: vi.fn(),
  },
  installed: vi.fn(),
}))
vi.mock('./speechPlugin', () => ({ SpeechRecognition: m.recognition, OnDeviceSpeech: { installed: m.installed } }))
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (_: string, fn: (state: { isActive: boolean }) => void) => {
      m.appState.push(fn)
      return Promise.resolve({ remove: () => Promise.resolve() })
    },
  },
}))

async function load(platform?: 'android' | 'ios') {
  vi.resetModules()
  if (platform) vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => platform })
  return (await import('./speech')).speechEngine()
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('in the browser', () => {
  let last: FakeRecognition
  class FakeRecognition {
    static available?: () => Promise<string>
    lang = ''
    processLocally?: boolean
    onstart = () => {}
    onresult = (_: object) => {}
    onerror = (_: { error: string }) => {}
    onend = () => {}
    start = vi.fn()
    stop = vi.fn()
    abort = vi.fn()
    constructor() {
      last = this
    }
    say(...parts: string[]) {
      this.onresult({ results: parts.map((transcript) => [{ transcript }]) })
    }
  }
  beforeEach(() => {
    FakeRecognition.available = undefined
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition)
  })

  it('has none where the browser has none', async () => {
    vi.stubGlobal('webkitSpeechRecognition', undefined)
    expect(await load()).toBeNull()
  })

  it('hands on the text while speaking and ends once', async () => {
    const on = handlers()
    ;(await load())!.start(on)
    expect(last.lang).toBe('de-DE')
    expect(last.start).toHaveBeenCalled()
    last.onstart()
    expect(on.onListening).toHaveBeenCalledTimes(1)
    last.say('Milch')
    last.say('Milch und', ' drei Eier')
    expect(on.onText.mock.calls).toEqual([['Milch'], ['Milch und drei Eier']])
    last.onend()
    last.onend()
    expect(on.onEnd.mock.calls).toEqual([[null]])
  })

  it.each([
    ['available', true],
    ['downloadable', undefined],
  ])('recognizes on the device only where German is there already (%s)', async (state, local) => {
    FakeRecognition.available = () => Promise.resolve(state)
    ;(await load())!.start(handlers())
    expect(last.processLocally).toBe(local)
  })

  it.each([
    ['not-allowed', 'denied'],
    ['no-speech', 'nothing'],
    ['network', 'network'],
    ['service-not-allowed', 'failed'],
  ])('reports %s as %s', async (code, error) => {
    const on = handlers()
    ;(await load())!.start(on)
    last.onerror({ error: code })
    last.onend()
    expect(on.onEnd.mock.calls).toEqual([[error]])
  })

  it('reports a start that throws', async () => {
    class Broken extends FakeRecognition {
      start = vi.fn(() => {
        throw new Error('InvalidStateError')
      })
    }
    vi.stubGlobal('webkitSpeechRecognition', Broken)
    const on = handlers()
    ;(await load())!.start(on)
    // Not before start() has returned its recording.
    expect(on.onEnd).not.toHaveBeenCalled()
    await flush()
    expect(on.onEnd.mock.calls).toEqual([['failed']])
  })

  it('turns off a microphone that comes on after giving up, or in the background', async () => {
    const engine = (await load())!
    engine.start(handlers()).cancel()
    last.abort.mockClear()
    last.onstart()
    expect(last.abort).toHaveBeenCalled()

    const on = handlers()
    engine.start(on)
    hide('hidden')
    last.onstart()
    expect(last.abort).toHaveBeenCalled()
    expect(on.onListening).not.toHaveBeenCalled()
    expect(on.onEnd.mock.calls).toEqual([[null]])
  })

  it('stops by hand, after a pause, without any speech and in the background', async () => {
    const engine = (await load())!
    const listen = () => {
      const on = handlers()
      const recording = engine.start(on)
      last.onstart()
      return { on, recording }
    }
    const byHand = listen()
    byHand.recording.stop()
    expect(last.stop).toHaveBeenCalledTimes(1)
    // The last words come after stop().
    last.say('Brot')
    expect(byHand.on.onText).toHaveBeenCalledWith('Brot')
    last.onend()
    expect(byHand.on.onEnd.mock.calls).toEqual([[null]])

    listen()
    last.say('Brot')
    vi.advanceTimersByTime(3_900)
    last.say('Brot und Butter')
    vi.advanceTimersByTime(3_900)
    expect(last.stop).not.toHaveBeenCalled()
    vi.advanceTimersByTime(100)
    expect(last.stop).toHaveBeenCalledTimes(1)
    last.onend()

    const silent = listen()
    vi.advanceTimersByTime(10_000)
    expect(last.stop).toHaveBeenCalledTimes(1)
    // This browser never says that it ended.
    vi.advanceTimersByTime(3_000)
    expect(silent.on.onEnd.mock.calls).toEqual([['nothing']])

    listen()
    hide('hidden')
    expect(last.stop).toHaveBeenCalledTimes(1)
  })

  it('calls no handler after cancel()', async () => {
    const on = handlers()
    const recording = (await load())!.start(on)
    last.onstart()
    recording.cancel()
    expect(last.abort).toHaveBeenCalled()
    last.say('Brot')
    last.onend()
    vi.advanceTimersByTime(20_000)
    expect(on.onText).not.toHaveBeenCalled()
    expect(on.onEnd).not.toHaveBeenCalled()
  })
})

describe('in the app', () => {
  const emit = (event: string, data: object) => [...(m.listeners.get(event) ?? [])].forEach((fn) => fn(data))
  const r = m.recognition
  beforeEach(() => {
    m.listeners.clear()
    m.appState.length = 0
    for (const mock of [...Object.values(r), m.installed]) mock.mockReset()
    r.available.mockResolvedValue({ available: true })
    r.checkPermissions.mockResolvedValue({ speechRecognition: 'granted' })
    r.start.mockResolvedValue({})
    r.stop.mockResolvedValue(undefined)
    m.installed.mockResolvedValue({ installed: false })
    r.isOnDeviceRecognitionAvailable.mockResolvedValue({ available: false })
    r.addListener.mockImplementation((event: string, fn: (data: object) => void) => {
      const all = m.listeners.get(event) ?? new Set()
      m.listeners.set(event, all.add(fn))
      return Promise.resolve({ remove: () => Promise.resolve(all.delete(fn)) })
    })
  })

  it('has none in an older shell without the plugin, and on a device without a recognizer', async () => {
    r.available.mockRejectedValue(new Error('"SpeechRecognition" plugin is not implemented on android'))
    expect(await load('android')).toBeNull()
    r.available.mockResolvedValue({ available: false })
    expect(await load('android')).toBeNull()
  })

  it('asks for the microphone only on start, and hands on the text', async () => {
    r.checkPermissions.mockResolvedValue({ speechRecognition: 'prompt' })
    r.requestPermissions.mockResolvedValue({ speechRecognition: 'granted' })
    const engine = (await load('android'))!
    await flush()
    expect(r.requestPermissions).not.toHaveBeenCalled()
    const on = handlers()
    engine.start(on)
    await flush()
    expect(r.requestPermissions).toHaveBeenCalledTimes(1)
    expect(r.start).toHaveBeenCalledWith(
      expect.objectContaining({ language: 'de-DE', partialResults: true, useOnDeviceRecognition: false }),
    )
    emit('listeningState', { state: 'started' })
    expect(on.onListening).toHaveBeenCalledTimes(1)
    emit('partialResults', { matches: ['Milch und Brot'] })
    expect(on.onText).toHaveBeenCalledWith('Milch und Brot')
    emit('listeningState', { state: 'stopped', errorCode: 'NO_MATCH' })
    expect(on.onEnd.mock.calls).toEqual([[null]])
    expect(m.listeners.get('partialResults')!.size).toBe(0)
    // A start that goes through only now belongs to nobody.
    expect(r.stop).not.toHaveBeenCalled()
    emit('listeningState', { state: 'started' })
    expect(r.stop).toHaveBeenCalledTimes(1)
  })

  it('does not record without the permission', async () => {
    r.checkPermissions.mockResolvedValue({ speechRecognition: 'denied' })
    r.requestPermissions.mockResolvedValue({ speechRecognition: 'denied' })
    const on = handlers()
    ;(await load('android'))!.start(on)
    await flush()
    expect(on.onEnd.mock.calls).toEqual([['denied']])
    expect(r.start).not.toHaveBeenCalled()
  })

  it('recognizes on the device where the model is installed, and asks each platform its own way', async () => {
    m.installed.mockResolvedValue({ installed: true })
    ;(await load('android'))!.start(handlers())
    await flush()
    expect(r.start).toHaveBeenLastCalledWith(expect.objectContaining({ useOnDeviceRecognition: true }))
    expect(r.isOnDeviceRecognitionAvailable).not.toHaveBeenCalled()

    r.isOnDeviceRecognitionAvailable.mockResolvedValue({ available: true })
    m.installed.mockClear()
    ;(await load('ios'))!.start(handlers())
    await flush()
    expect(r.start).toHaveBeenLastCalledWith(
      expect.objectContaining({ useOnDeviceRecognition: true, preferLegacyRecognizer: true }),
    )
    expect(m.installed).not.toHaveBeenCalled()
  })

  it.each([
    ['NETWORK', 'network'],
    ['MICROPHONE_PERMISSION_DENIED', 'denied'],
    ['SPEECH_TIMEOUT', 'nothing'],
    ['AUDIO', 'failed'],
  ])('reports %s as %s', async (errorCode, error) => {
    const on = handlers()
    ;(await load('android'))!.start(on)
    await flush()
    emit('listeningState', { state: 'started' })
    emit('listeningState', { state: 'stopped', errorCode })
    expect(on.onEnd.mock.calls).toEqual([[error]])
  })

  it('does not wait long for the answer whether German is on the device, but still takes it', async () => {
    let answer = (_: object) => {}
    m.installed.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const loading = load('android')
    await vi.advanceTimersByTimeAsync(2_000)
    const engine = (await loading)!
    answer({ installed: true })
    await flush()
    engine.start(handlers())
    await flush()
    expect(r.start).toHaveBeenCalledWith(expect.objectContaining({ useOnDeviceRecognition: true }))
  })

  it('does not take the permission question for leaving the app', async () => {
    r.checkPermissions.mockResolvedValue({ speechRecognition: 'prompt' })
    let allow = (_: object) => {}
    r.requestPermissions.mockReturnValue(new Promise((resolve) => (allow = resolve)))
    const on = handlers()
    ;(await load('ios'))!.start(on)
    await flush()
    m.appState.forEach((fn) => fn({ isActive: false }))
    allow({ speechRecognition: 'granted' })
    await flush()
    emit('listeningState', { state: 'started' })
    expect(on.onListening).toHaveBeenCalled()
  })

  it('leaves the next recording alone when an old start() fails late', async () => {
    const engine = (await load('android'))!
    let fail = (_: Error) => {}
    r.start.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
    engine.start(handlers())
    await flush()
    emit('listeningState', { state: 'stopped' })
    engine.start(handlers())
    await flush()
    fail(new Error('late'))
    await flush()
    emit('listeningState', { state: 'started' })
    expect(r.stop).not.toHaveBeenCalled()
  })

  it('never starts when given up during the permission question', async () => {
    let answer = (_: object) => {}
    r.checkPermissions.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const recording = (await load('android'))!.start(handlers())
    await flush()
    recording.cancel()
    answer({ speechRecognition: 'granted' })
    await flush()
    expect(r.start).not.toHaveBeenCalled()
  })

  it('stops when the app leaves the foreground, and turns off a microphone that comes on late', async () => {
    const engine = (await load('android'))!
    engine.start(handlers())
    await flush()
    emit('listeningState', { state: 'started' })
    await flush()
    m.appState.forEach((fn) => fn({ isActive: false }))
    expect(r.stop).toHaveBeenCalledTimes(1)
    emit('listeningState', { state: 'stopped' })

    // Left between start() and the microphone coming on.
    m.appState.length = 0
    engine.start(handlers())
    await flush()
    m.appState.forEach((fn) => fn({ isActive: false }))
    r.stop.mockClear()
    emit('listeningState', { state: 'started' })
    expect(r.stop).toHaveBeenCalled()
    emit('listeningState', { state: 'stopped' })

    const late = engine.start(handlers())
    await flush()
    late.cancel()
    r.stop.mockClear()
    emit('listeningState', { state: 'started' })
    expect(r.stop).toHaveBeenCalledTimes(1)
  })

  it('waits for the recording before it to be over', async () => {
    const engine = (await load('android'))!
    const first = engine.start(handlers())
    await flush()
    emit('listeningState', { state: 'started' })
    first.cancel()
    engine.start(handlers())
    await flush()
    expect(r.start).toHaveBeenCalledTimes(1)
    emit('listeningState', { state: 'stopped' })
    await flush()
    expect(r.start).toHaveBeenCalledTimes(2)
  })
})
