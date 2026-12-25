// Speech to text for „Artikel einsprechen“ (#837): the browser's Web Speech API, in the app the Capgo plugin. Foodly
// never sees the audio; who turns it into text is up to the device or browser, on the device itself where it can.
import { onAppPause, onAppResume } from './appState'
import { isNative, platform } from './platform'

const LANGUAGE = 'de-DE'
// The recognizers end after a pause by themselves, except on iOS.
const SILENCE_MS = 4_000
const NO_SPEECH_MS = 10_000
// Some browsers never report the end after stop().
const STOP_GUARD_MS = 3_000
// Android may never answer whether German is on the device.
const INSTALLED_MS = 2_000

export type SpeechError = 'denied' | 'nothing' | 'network' | 'failed'
/** None is called before `start` has returned. */
export interface SpeechHandlers {
  /** The microphone is on. */
  onListening: () => void
  /** Everything said in this recording so far; later calls correct earlier ones. */
  onText: (text: string) => void
  /** Exactly once, unless cancelled. The text so far stays valid with an error, too. */
  onEnd: (error: SpeechError | null) => void
}
export interface Recording {
  /** Ends it; what was said last may still arrive before `onEnd`. */
  stop: () => void
  /** Ends it, and no handler is called any more. */
  cancel: () => void
}
export interface SpeechEngine {
  start: (handlers: SpeechHandlers) => Recording
}

type Source = {
  /** Resolves once started; `ended` may come before or after. */
  begin: (on: {
    listening: () => void
    text: (text: string) => void
    ended: (error: SpeechError | null) => void
    /** The question for the microphone is answered; it may have looked like leaving the app. */
    asked: () => void
    /** Whether the recording was given up while the source was still getting ready. */
    over: () => boolean
  }) => void
  stop: () => void
  /** Off at once; nothing more is wanted. */
  abort: () => void
}

function record(source: Source, handlers: SpeechHandlers): Recording {
  let over = false
  let listening = false
  let stopping = false
  let heard = false
  let silence: ReturnType<typeof setTimeout> | undefined
  let guard: ReturnType<typeof setTimeout> | undefined
  // Left while the microphone was still coming on.
  let away = false

  const cleanUp = () => {
    over = true
    clearTimeout(silence)
    clearTimeout(guard)
    for (const unwatch of watches) unwatch()
  }
  const end = (error: SpeechError | null) => {
    if (over) return
    cleanUp()
    // Silence after something was said is the normal end; so is any error stopping it by hand brings up.
    const harmless = error === null || error === 'nothing' || stopping
    handlers.onEnd(harmless ? (heard ? null : 'nothing') : error)
  }
  const stop = () => {
    if (over || stopping) return
    stopping = true
    clearTimeout(silence)
    // Not on yet: nothing was said, and nothing needs to be waited for.
    if (!listening) {
      cleanUp()
      source.abort()
      handlers.onEnd(null)
      return
    }
    guard = setTimeout(() => {
      source.abort()
      end(null)
    }, STOP_GUARD_MS)
    source.stop()
  }
  const wait = (ms: number) => {
    clearTimeout(silence)
    if (!stopping) silence = setTimeout(stop, ms)
  }

  const onHidden = () => {
    if (document.visibilityState === 'hidden' && listening) stop()
  }
  document.addEventListener('visibilitychange', onHidden)
  const watches = [
    () => document.removeEventListener('visibilitychange', onHidden),
    onAppPause(() => {
      away = true
      if (listening) stop()
    }),
    onAppResume(() => {
      away = false
    }),
  ]
  source.begin({
    listening: () => {
      if (over || listening) return
      if (away || document.visibilityState === 'hidden') {
        stop()
        return
      }
      listening = true
      handlers.onListening()
      wait(NO_SPEECH_MS)
    },
    text: (text) => {
      if (over || text.trim() === '') return
      heard = true
      handlers.onText(text.trim())
      wait(SILENCE_MS)
    },
    ended: end,
    asked: () => {
      away = false
    },
    over: () => over,
  })
  return {
    stop,
    cancel: () => {
      if (over) return
      cleanUp()
      source.abort()
    },
  }
}

// ── Web ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

// Only what is used here; TypeScript's DOM types don't have the API.
interface WebRecognition {
  lang: string
  interimResults: boolean
  processLocally?: boolean
  onstart: (() => void) | null
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
interface WebRecognitionConstructor {
  new (): WebRecognition
  // Chrome from 139 on.
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>
}

const WEB_ERRORS: Record<string, SpeechError> = {
  'not-allowed': 'denied',
  'no-speech': 'nothing',
  aborted: 'nothing',
  network: 'network',
}

async function webEngine(): Promise<SpeechEngine | null> {
  const scope = window as typeof window & {
    SpeechRecognition?: WebRecognitionConstructor
    webkitSpeechRecognition?: WebRecognitionConstructor
  }
  const Recognition = scope.SpeechRecognition ?? scope.webkitSpeechRecognition
  if (!Recognition) return null
  // Asked here, not on the tap: Safari wants start() in the tap's wake.
  const local =
    (await Recognition.available?.({ langs: [LANGUAGE], processLocally: true }).catch(() => null)) === 'available'
  return {
    start: (handlers) => {
      let recognition: WebRecognition | null = null
      return record(
        {
          begin: (on) => {
            let error: SpeechError | null = null
            try {
              recognition = new Recognition()
              recognition.lang = LANGUAGE
              recognition.interimResults = true
              if (local) recognition.processLocally = true
              const own = recognition
              recognition.onstart = () => {
                on.listening()
                // Given up while the browser was still asking for the microphone.
                if (on.over()) own.abort()
              }
              recognition.onresult = ({ results }) =>
                on.text(
                  Array.from(results, (result) => result[0].transcript.trim())
                    .filter(Boolean)
                    .join(' '),
                )
              recognition.onerror = (e) => {
                error = WEB_ERRORS[e.error] ?? 'failed'
              }
              recognition.onend = () => on.ended(error)
              recognition.start()
            } catch {
              queueMicrotask(() => on.ended('failed'))
            }
          },
          stop: () => recognition?.stop(),
          abort: () => recognition?.abort(),
        },
        handlers,
      )
    },
  }
}

// ── App ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

const NATIVE_ERRORS: Record<string, SpeechError> = {
  INSUFFICIENT_PERMISSIONS: 'denied',
  MICROPHONE_PERMISSION_DENIED: 'denied',
  NO_MATCH: 'nothing',
  SPEECH_TIMEOUT: 'nothing',
  NETWORK: 'network',
  NETWORK_TIMEOUT: 'network',
  SERVER: 'network',
  SERVER_DISCONNECTED: 'network',
}

let plugin: Promise<typeof import('./speechPlugin')> | null = null
const loadPlugin = () => (plugin ??= import('./speechPlugin'))

// The plugin runs one session at a time and rejects a second one until the first is torn down.
let previous: Promise<void> = Promise.resolve()
// A start on the device waits for Android's answer first and may go through after the session was ended: such a
// microphone belongs to nobody and goes off again.
let owned = false
let watching = false

async function nativeEngine(): Promise<SpeechEngine | null> {
  const { SpeechRecognition, OnDeviceSpeech } = await loadPlugin()
  // An older shell without the plugin rejects here.
  if (!(await SpeechRecognition.available()).available) return null
  // Android: not the plugin's own check. That one also says yes to a model that is only downloadable; start() would then
  // download it first and turn the microphone on whenever that is done, even with the dialog long closed.
  const onDevice = (
    platform() === 'android'
      ? OnDeviceSpeech.installed({ language: LANGUAGE }).then((r) => r.installed)
      : SpeechRecognition.isOnDeviceRecognitionAvailable({ language: LANGUAGE, preferLegacyRecognizer: true }).then(
          (r) => r.available,
        )
  ).catch(() => false)
  // A late answer still counts for the recordings after it.
  let local = false
  await Promise.race([
    onDevice.then((answer) => {
      local = answer
    }),
    new Promise((resolve) => setTimeout(resolve, INSTALLED_MS)),
  ])
  if (!watching) {
    watching = true
    await SpeechRecognition.addListener('listeningState', ({ state }) => {
      if (state === 'started' && !owned) void SpeechRecognition.stop().catch(() => {})
    })
  }

  return {
    start: (handlers) => {
      let begun = false
      const stopPlugin = () => {
        if (begun) void SpeechRecognition.stop().catch(() => {})
      }
      return record(
        {
          begin: (on) => {
            const before = previous
            let release = () => {}
            previous = new Promise((resolve) => (release = resolve))
            const handles: { remove: () => Promise<void> }[] = []
            let finished = false
            const finish = (error: SpeechError | null) => {
              // Once: start() may still reject after the end, when the next recording is on.
              if (finished) return
              finished = true
              if (begun) owned = false
              for (const handle of handles.splice(0)) void handle.remove()
              release()
              on.ended(error)
            }
            const run = async () => {
              await before
              let permission = (await SpeechRecognition.checkPermissions()).speechRecognition
              if (permission !== 'granted' && !on.over())
                permission = (await SpeechRecognition.requestPermissions()).speechRecognition
              if (on.over() || document.visibilityState === 'hidden') return finish(null)
              on.asked()
              if (permission !== 'granted') return finish('denied')
              handles.push(
                await SpeechRecognition.addListener('partialResults', ({ matches }) => on.text(matches?.[0] ?? '')),
                await SpeechRecognition.addListener('listeningState', ({ state, errorCode }) => {
                  if (state === 'started') {
                    on.listening()
                    // Given up between start() and here.
                    if (on.over()) stopPlugin()
                  }
                  if (state === 'stopped') finish(errorCode ? (NATIVE_ERRORS[errorCode] ?? 'failed') : null)
                }),
              )
              if (on.over()) return finish(null)
              begun = true
              owned = true
              await SpeechRecognition.start({
                language: LANGUAGE,
                maxResults: 1,
                partialResults: true,
                popup: false,
                useOnDeviceRecognition: local,
                // iOS: the newer path may start and stop without a result (the plugin's own note).
                preferLegacyRecognizer: true,
              })
            }
            run().catch(() => finish('failed'))
          },
          stop: stopPlugin,
          abort: stopPlugin,
        },
        handlers,
      )
    },
  }
}

/** null: this device or browser has no speech recognition (or an app shell from before #837). */
export function speechEngine(): Promise<SpeechEngine | null> {
  return (isNative() ? nativeEngine() : webEngine()).catch(() => null)
}
