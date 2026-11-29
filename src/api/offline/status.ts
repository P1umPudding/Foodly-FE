// Whether the app reads from the offline cache: offline mode on and either the browser reports no network or the
// last request failed at the network level (`unreachable`, reset by the next success). HTTP errors don't count.
import { NetworkError } from '../http'
import { loadOfflineSettings, subscribeOfflineSettings } from './settings'

let unreachable = false
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((fn) => fn())

if (typeof window !== 'undefined') {
  window.addEventListener('online', notify)
  window.addEventListener('offline', notify)
}
subscribeOfflineSettings(notify)

export function subscribeOffline(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const offlineEnabled = () => loadOfflineSettings().enabled
const browserOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

export function isOffline(): boolean {
  return offlineEnabled() && (browserOffline() || unreachable)
}

// The upload talks to the live fetchers directly, so it reports reachability itself.
export const markReachable = (ok: boolean) => setUnreachable(!ok)

function setUnreachable(next: boolean) {
  if (unreachable === next) return
  unreachable = next
  notify()
}

export async function withOfflineFallback<T>(live: () => Promise<T>, cached: () => Promise<T | undefined>): Promise<T> {
  const fromCache = async () => {
    const value = await cached().catch(() => undefined)
    if (value === undefined) throw new Error('Offline nicht verfügbar')
    return value
  }
  if (browserOffline()) return fromCache()
  try {
    const value = await live()
    setUnreachable(false)
    return value
  } catch (e) {
    if (!(e instanceof NetworkError)) throw e
    setUnreachable(true)
    return fromCache()
  }
}
