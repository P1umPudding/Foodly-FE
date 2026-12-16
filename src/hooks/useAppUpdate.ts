// „Nach Updates suchen“ (#562): one result shared by the profile and the daily check at start, so „Ansehen“ in the
// toast lands on a profile that already shows „Update auf …“.
import { useSyncExternalStore } from 'react'
import { foodly } from '../api'
import { releaseUrls, type AppUpdate } from '../api/appRelease'
import { appUrl } from '../lib/shareLink'
import { platform } from '../native/platform'
import { loadPref, savePref, withBridgeTimeout } from '../native/storage'

export type AppUpdateState =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'done'; result: AppUpdate }
  | { phase: 'failed' }

// Android only: the APK is all there is to update, and the check needs the web app's HTTPS address.
export const canCheckAppUpdate = (): boolean => platform() === 'android' && releaseUrls(appUrl()) !== null

let state: AppUpdateState = { phase: 'idle' }
let running: Promise<AppUpdate | null> | null = null
let autoChecked = false
const listeners = new Set<() => void>()

function set(next: AppUpdateState) {
  state = next
  listeners.forEach((listener) => listener())
}

export function checkForAppUpdate(): Promise<AppUpdate | null> {
  return (running ??= (async () => {
    set({ phase: 'checking' })
    try {
      const result = await foodly.appUpdate()
      set({ phase: 'done', result })
      return result
    } catch (error) {
      console.error(error)
      set({ phase: 'failed' })
      return null
    } finally {
      running = null
    }
  })())
}

export const LAST_CHECK_KEY = 'foodly.appUpdateCheckedAt'

// Calendar days in local time: a check at 8:00 and the next start at 7:55 the following morning still checks.
export function checkedToday(lastCheck: number | null, now: number): boolean {
  if (lastCheck === null || !Number.isFinite(lastCheck)) return false
  return new Date(lastCheck).toDateString() === new Date(now).toDateString()
}

// Once per start and at most once a day. Only an answer from the server counts as the day's check: offline or failed,
// the next start tries again. Silent: the profile only learns of a new version, never of a check nobody asked for.
export async function autoCheckAppUpdate(now = Date.now()): Promise<AppUpdate | null> {
  if (autoChecked || !canCheckAppUpdate()) return null
  autoChecked = true
  let result: AppUpdate
  try {
    const stored = await withBridgeTimeout(loadPref(LAST_CHECK_KEY))
    if (checkedToday(stored === null ? null : Number(stored), now)) return null
    result = await foodly.appUpdate()
  } catch (error) {
    console.error(error)
    return null
  }
  if (result.status === 'offline') return result
  void savePref(LAST_CHECK_KEY, String(now)).catch(console.error)
  if (result.status === 'available' && state.phase !== 'checking') set({ phase: 'done', result })
  return result
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function useAppUpdate(): AppUpdateState {
  return useSyncExternalStore(subscribe, () => state)
}

export function resetAppUpdateForTests() {
  state = { phase: 'idle' }
  running = null
  autoChecked = false
}
