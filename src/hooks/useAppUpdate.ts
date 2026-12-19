// „Nach Updates suchen“ (#562): one result shared by the profile and the daily check at start, so „Ansehen“ in the
// toast lands on a profile that already shows „Update auf …“.
import { useSyncExternalStore } from 'react'
import { foodly } from '../api'
import { releaseUrls, type AppUpdate } from '../api/appRelease'
import { atStartDownload, downloadLiveBundle } from '../api/liveUpdate'
import type { StageResult } from '../native/liveUpdate'
import { appUrl } from '../lib/shareLink'
import { platform } from '../native/platform'
import { loadPref, savePref, withBridgeTimeout } from '../native/storage'

export type AppUpdateState =
  | { phase: 'idle' }
  | { phase: 'checking' }
  // A newer web bundle is being downloaded (#794): „Neue Version <versionName> wird geladen …“.
  | { phase: 'downloading'; versionName: string }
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

type LiveDownload = Extract<AppUpdate, { status: 'live-download' }>

// What a finished download means for the profile; null: nothing was downloaded (the start's check found nothing).
function afterDownload(result: LiveDownload, outcome: StageResult | null): AppUpdate | null {
  if (outcome === null) return null
  const { versionName, apkUrl } = result
  if (outcome === 'staged') return { status: 'live-ready', versionName, bundleVersion: result.bundle.bundleVersion }
  // A single failed download is tried again (the next start, a tap); given up or a wrong sha256 only the APK fixes.
  return { status: 'live-failed', versionName, apkUrl, apkFallback: outcome !== 'failed' }
}

async function download(result: LiveDownload, outcome: Promise<StageResult | null>): Promise<AppUpdate | null> {
  set({ phase: 'downloading', versionName: result.versionName })
  const next = afterDownload(result, await outcome)
  set(next ? { phase: 'done', result: next } : { phase: 'idle' })
  return next
}

// The start's live update (src/main.tsx) downloads this bundle already: its result instead of a second download. Only
// when the start downloaded nothing or another version (its version.json failed, or a deploy came in between) does the
// daily check download, which then is the start's only download of this version.
async function joinStartDownload(result: LiveDownload): Promise<StageResult | null> {
  const atStart = await atStartDownload()
  const { bundle } = result
  return atStart?.version === bundle.bundleVersion ? atStart.result : downloadLiveBundle(bundle)
}

// A tap: check, and download a newer bundle right away (joining one the start already runs).
export function checkForAppUpdate(): Promise<AppUpdate | null> {
  return (running ??= (async () => {
    set({ phase: 'checking' })
    try {
      const result = await foodly.appUpdate()
      if (result.status === 'live-download') return await download(result, downloadLiveBundle(result.bundle))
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
  // A tap meanwhile owns the state (`running` covers its check and its download); a check that found nothing new
  // stays silent in the profile.
  if (running || result.status === 'current') return result
  if (result.status === 'live-download') {
    running = download(result, joinStartDownload(result)).finally(() => {
      running = null
    })
    return result
  }
  set({ phase: 'done', result })
  return result
}

// Worth a toast at start: a newer version, whether as APK or as web bundle, and one the app no longer gets by itself.
export const announcesUpdate = (result: AppUpdate | null): boolean =>
  result?.status === 'available' ||
  result?.status === 'live-download' ||
  result?.status === 'live-ready' ||
  (result?.status === 'live-failed' && result.apkFallback)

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
