// Values that must survive iOS clearing the WebView's localStorage: the signed-in session (E5), the offline
// settings (#364) and the offline store's owner (#420). The native shell keeps them in Preferences; the web build never loads the plugin. Writes run
// through one queue so the last write wins even when an earlier one resolves late.

const AUTH_KEY = 'foodly.auth'

let plugin: Promise<typeof import('@capacitor/preferences')> | null = null
const loadPlugin = () => (plugin ??= import('@capacitor/preferences'))

let queue: Promise<unknown> = Promise.resolve()
function run(op: () => Promise<void>): Promise<void> {
  const p = queue.then(op)
  queue = p.catch(() => {})
  return p
}

// A bridge that never answers must not leave the app blank (it renders only after bootstrap()) or hold a caller
// forever. Shared by the session, the offline settings and the network type so all give up at the same time.
export const BRIDGE_TIMEOUT_MS = 3_000

export function withBridgeTimeout<T>(promise: Promise<T>, plugin = 'Preferences'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${plugin} timed out`)), BRIDGE_TIMEOUT_MS)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

export async function loadPref(key: string): Promise<string | null> {
  const { Preferences } = await loadPlugin()
  return (await Preferences.get({ key })).value ?? null
}

export function savePref(key: string, value: string | null): Promise<void> {
  return run(async () => {
    const { Preferences } = await loadPlugin()
    if (value === null) await Preferences.remove({ key })
    else await Preferences.set({ key, value })
  })
}

export const removePref = (key: string): Promise<void> => savePref(key, null)

export const loadAuth = (): Promise<string | null> => loadPref(AUTH_KEY)
export const saveAuth = (value: string | null): Promise<void> => savePref(AUTH_KEY, value)
