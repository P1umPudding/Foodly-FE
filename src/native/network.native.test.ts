// The native path (#362): @capacitor/network mocked. The module keeps the last change event, so every test imports a
// fresh copy.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Status = { connected: boolean; connectionType: string }

const m = vi.hoisted(() => ({
  getStatus: vi.fn<() => Promise<Status>>(),
  addListener: vi.fn<(event: string, fn: (status: Status) => void) => Promise<{ remove: () => Promise<void> }>>(),
  emit: (_status: Status) => {},
}))

vi.mock('./platform', () => ({ isNative: () => true }))
vi.mock('@capacitor/network', () => ({ Network: { getStatus: m.getStatus, addListener: m.addListener } }))

const status = (connectionType: string): Status => ({ connected: connectionType !== 'none', connectionType })

async function load() {
  vi.resetModules()
  return import('./network')
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  m.getStatus.mockReset().mockResolvedValue(status('wifi'))
  m.addListener.mockReset().mockImplementation((_event, fn) => {
    m.emit = fn
    return Promise.resolve({ remove: () => Promise.resolve() })
  })
})
afterEach(() => vi.useRealTimers())

describe('connectionType natively', () => {
  it('maps the plugin status: Wi-Fi to Wi-Fi, everything else to mobile', async () => {
    for (const [type, expected] of [
      ['wifi', 'wifi'],
      ['cellular', 'mobile'],
      ['none', 'mobile'],
      ['unknown', 'mobile'],
    ]) {
      m.getStatus.mockResolvedValue(status(type))
      const { connectionType } = await load()
      expect(await connectionType()).toBe(expected)
    }
  })

  it('counts a failing plugin as mobile', async () => {
    m.getStatus.mockRejectedValue(new Error('no bridge'))
    const { connectionType } = await load()
    expect(await connectionType()).toBe('mobile')
  })

  it('counts a plugin that never answers as mobile after the bridge timeout', async () => {
    vi.useFakeTimers()
    m.getStatus.mockReturnValue(new Promise(() => {}))
    const { connectionType } = await load()
    const type = connectionType()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await type).toBe('mobile')
  })

  it('follows networkStatusChange without asking again and tells subscribers', async () => {
    m.getStatus.mockResolvedValue(status('cellular'))
    const { connectionType, onConnectionTypeChange } = await load()
    const fn = vi.fn()
    const unsubscribe = onConnectionTypeChange(fn)
    expect(await connectionType()).toBe('mobile')
    await flush()
    m.emit(status('wifi'))
    expect(fn).toHaveBeenCalledExactlyOnceWith('wifi')
    expect(await connectionType()).toBe('wifi')
    expect(m.getStatus).toHaveBeenCalledOnce()
    unsubscribe()
    m.emit(status('cellular'))
    expect(fn).toHaveBeenCalledOnce()
    expect(await connectionType()).toBe('mobile')
  })

  it('registers one listener, shares one getStatus between concurrent calls and keeps its answer', async () => {
    const { connectionType, onConnectionTypeChange } = await load()
    onConnectionTypeChange(() => {})
    expect(await Promise.all([connectionType(), connectionType(), connectionType()])).toEqual(['wifi', 'wifi', 'wifi'])
    expect(m.getStatus).toHaveBeenCalledOnce()
    // Once the listener is in place, the next answer is kept.
    await flush()
    await connectionType()
    const calls = m.getStatus.mock.calls.length
    expect(await connectionType()).toBe('wifi')
    expect(await connectionType()).toBe('wifi')
    expect(m.getStatus).toHaveBeenCalledTimes(calls)
    expect(m.addListener).toHaveBeenCalledOnce()
  })

  it('stays quiet on a first event that repeats the known type', async () => {
    const { connectionType, onConnectionTypeChange } = await load()
    const fn = vi.fn()
    onConnectionTypeChange(fn)
    await connectionType()
    await flush()
    m.emit(status('wifi'))
    expect(fn).not.toHaveBeenCalled()
  })

  it('reports a switch to Wi-Fi after a failed getStatus (served mobile)', async () => {
    m.getStatus.mockRejectedValue(new Error('no bridge'))
    const { connectionType, onConnectionTypeChange } = await load()
    const fn = vi.fn()
    onConnectionTypeChange(fn)
    expect(await connectionType()).toBe('mobile')
    await flush()
    m.emit(status('wifi'))
    expect(fn).toHaveBeenCalledExactlyOnceWith('wifi')
  })

  it('lets an event that arrives during getStatus win', async () => {
    let answer: (s: Status) => void = () => {}
    m.getStatus.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { connectionType } = await load()
    const type = connectionType()
    await flush()
    m.emit(status('wifi'))
    answer(status('cellular'))
    expect(await type).toBe('wifi')
  })

  it('asks getStatus every time when the listener cannot be registered', async () => {
    m.addListener.mockRejectedValue(new Error('no listener'))
    const { connectionType } = await load()
    expect(await connectionType()).toBe('wifi')
    m.getStatus.mockResolvedValue(status('cellular'))
    expect(await connectionType()).toBe('mobile')
  })

  it('reports a switch to Wi-Fi made in the background', async () => {
    m.getStatus.mockResolvedValue(status('cellular'))
    const { connectionType, onConnectionTypeChange } = await load()
    const fn = vi.fn()
    onConnectionTypeChange(fn)
    expect(await connectionType()).toBe('mobile')
    await flush()
    m.getStatus.mockResolvedValue(status('wifi'))
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(fn).toHaveBeenCalledExactlyOnceWith('wifi')
    expect(await connectionType()).toBe('wifi')
  })

  it('asks again after the app returns to the foreground', async () => {
    m.getStatus.mockResolvedValue(status('cellular'))
    const { connectionType } = await load()
    await connectionType()
    await flush()
    m.emit(status('wifi'))
    expect(await connectionType()).toBe('wifi')
    m.getStatus.mockResolvedValue(status('cellular'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(await connectionType()).toBe('mobile')
  })
})
