// Live updates of the web bundle (#563): @capgo/capacitor-updater in manual, self-hosted mode (capacitor.config.ts).
// A downloaded bundle waits for the next start: the plugin would otherwise switch when the app goes to the background
// and reload the WebView under the user (cook mode, an open editor). So it is queued with a `kill` delay, and
// applyStagedBundle() switches at the next start while the splash screen still covers the app. The new bundle must
// call notifyBundleReady() within the plugin's appReadyTimeout (10 s), or the plugin rolls back to the previous one.
// Only release builds take part: scripts/build-apk.sh sets VITE_BUNDLE_VERSION, a hand-synced build never gets
// replaced by a bundle from the server. Every failure is logged, never thrown.
import type { LiveState } from '../api/appRelease'
import { platform } from './platform'
import { loadPref, savePref, withBridgeTimeout } from './storage'

export const STAGED_KEY = 'foodly.liveUpdate.staged'

let pluginModule: Promise<typeof import('@capgo/capacitor-updater')> | null = null
const loadPlugin = () => (pluginModule ??= import('@capgo/capacitor-updater'))

export function activeBundleVersion(): number | null {
  const version = Number(import.meta.env.VITE_BUNDLE_VERSION)
  return Number.isInteger(version) && version > 0 ? version : null
}

export const liveUpdatesEnabled = (): boolean => platform() === 'android' && activeBundleVersion() !== null

// After the first render, with the session loaded (main.tsx). Every native build: the plugin is in every APK.
export async function notifyBundleReady(): Promise<void> {
  if (platform() !== 'android') return
  try {
    const { CapacitorUpdater } = await loadPlugin()
    await CapacitorUpdater.notifyAppReady()
  } catch (error) {
    console.error(error)
  }
}

// Before the first render. reload() replaces this page, so on success the promise never settles.
export async function applyStagedBundle(): Promise<void> {
  if (!liveUpdatesEnabled()) return
  try {
    const { CapacitorUpdater } = await loadPlugin()
    const next = await withBridgeTimeout(CapacitorUpdater.getNextBundle(), 'CapacitorUpdater')
    // After a rollback the plugin may leave the pointer on a deleted bundle; only a ready one is worth a reload.
    if (next?.status !== 'pending' && next?.status !== 'success') return
    await CapacitorUpdater.reload()
  } catch (error) {
    console.error(error)
  }
}

// The bundle the plugin switches to at the next start (#794). BundleInfo.version is the string given to download();
// a deleted bundle's info has none, the builtin one carries the APK's versionName: neither is a ready bundle.
export async function nextBundleVersion(): Promise<number | null> {
  const { CapacitorUpdater } = await loadPlugin()
  const next = await withBridgeTimeout(CapacitorUpdater.getNextBundle(), 'CapacitorUpdater')
  if (next?.status !== 'pending' && next?.status !== 'success') return null
  const version = Number(next.version)
  return Number.isInteger(version) && version > 0 ? version : null
}

// „Jetzt neu starten“ in the profile (#794): the user asks for it, so unlike the automatic switch it may reload now.
// Saves still in flight (pendingSaves, capped at 10 s) land first. On success the page reloads and the promise never
// settles; 'nothing' when no bundle of at least `version` is queued, 'failed' when the plugin refuses.
export async function restartWithStagedBundle(
  version: number,
  waitForSaves: () => Promise<void> | null = () => null,
): Promise<'nothing' | 'failed'> {
  try {
    const next = await nextBundleVersion()
    if (next === null || next < version) return 'nothing'
    await waitForSaves()
    const { CapacitorUpdater } = await loadPlugin()
    await CapacitorUpdater.reload()
    // Resolved: the plugin is switching; the WebView reloads with the new bundle.
    return await new Promise<never>(() => {})
  } catch (error) {
    console.error(error)
    return 'failed'
  }
}

// For „Nach Updates suchen“ (#794). undefined outside release builds, and when the plugin or Preferences don't answer:
// the check then decides as before live updates rather than failing.
export async function liveUpdateState(): Promise<LiveState | undefined> {
  const active = activeBundleVersion()
  if (!liveUpdatesEnabled() || active === null) return undefined
  try {
    const [staged, next] = await Promise.all([stagedBundleVersion(), nextBundleVersion()])
    return { active, staged, next }
  } catch (error) {
    console.error(error)
    return undefined
  }
}

export async function stagedBundleVersion(): Promise<number | null> {
  const value = Number(await withBridgeTimeout(loadPref(STAGED_KEY)))
  return Number.isInteger(value) && value > 0 ? value : null
}

export interface BundleDownload {
  version: number
  url: string
  sha256: string
}

// The plugin reports a wrong sha256 only as a failed download, like being offline. After this many failed downloads
// of one version the app gives up on it until a newer release, so a broken zip is not fetched again at every start.
export const MAX_DOWNLOAD_ATTEMPTS = 3
export const ATTEMPTS_KEY = 'foodly.liveUpdate.attempts'

// Downloads the bundle and queues it for the next start. The plugin checks the sha256 itself and refuses a mismatch
// (the download rejects); the second check here keeps that promise even if a plugin update changed it.
// 'given-up': this failure was the last attempt; the version stays out until a newer release (#794 offers the APK).
export type StageResult = 'staged' | 'rejected' | 'failed' | 'given-up'

export async function stageBundle(bundle: BundleDownload): Promise<StageResult> {
  const version = String(bundle.version)
  try {
    const { CapacitorUpdater } = await loadPlugin()
    let downloaded
    try {
      downloaded = await CapacitorUpdater.download({ url: bundle.url, version, checksum: bundle.sha256 })
    } catch (error) {
      console.error(error)
      const [attemptedVersion, count] = (await withBridgeTimeout(loadPref(ATTEMPTS_KEY)))?.split(':') ?? []
      const attempts = (attemptedVersion === version ? Number(count) || 0 : 0) + 1
      if (attempts >= MAX_DOWNLOAD_ATTEMPTS) {
        await savePref(STAGED_KEY, version)
        return 'given-up'
      }
      await savePref(ATTEMPTS_KEY, `${version}:${attempts}`)
      return 'failed'
    }
    if (downloaded.checksum.toLowerCase() !== bundle.sha256) {
      await savePref(STAGED_KEY, version)
      await CapacitorUpdater.delete({ id: downloaded.id })
      return 'rejected'
    }
    // The delay first: between next() and it, a switch to the background would already reload the WebView.
    await CapacitorUpdater.setMultiDelay({ delayConditions: [{ kind: 'kill' }] })
    await CapacitorUpdater.next({ id: downloaded.id })
    await savePref(STAGED_KEY, version)
    return 'staged'
  } catch (error) {
    console.error(error)
    return 'failed'
  }
}
