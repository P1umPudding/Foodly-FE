// Live updates of the web bundle (#563): @capgo/capacitor-updater in manual, self-hosted mode (capacitor.config.ts).
// A downloaded bundle waits for the next start: the plugin would otherwise switch when the app goes to the background
// and reload the WebView under the user (cook mode, an open editor). So it is queued with a `kill` delay, and
// applyStagedBundle() switches at the next start while the splash screen still covers the app. The new bundle must
// call notifyBundleReady() within the plugin's appReadyTimeout (10 s), or the plugin rolls back to the previous one.
// Only release builds take part: scripts/build-apk.sh sets VITE_BUNDLE_VERSION, a hand-synced build never gets
// replaced by a bundle from the server. Every failure is logged, never thrown.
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

// Before the first render. reload() replaces this page, so on success the promise never settles; a bundle the plugin
// rolled back before is marked as failed and not offered again.
export async function applyStagedBundle(): Promise<void> {
  if (!liveUpdatesEnabled()) return
  try {
    const { CapacitorUpdater } = await loadPlugin()
    const next = await withBridgeTimeout(CapacitorUpdater.getNextBundle(), 'CapacitorUpdater')
    if (!next || next.status === 'error') return
    await CapacitorUpdater.reload()
  } catch (error) {
    console.error(error)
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

// Downloads the bundle and queues it for the next start. The plugin checks the sha256 itself and refuses a mismatch;
// the second check here keeps that promise even if a plugin update changed it. A failed download (offline, a
// challenge page) is retried at the next start; a bundle with the wrong sha256 is discarded and not tried again.
export async function stageBundle(bundle: BundleDownload): Promise<'staged' | 'rejected' | 'failed'> {
  try {
    const { CapacitorUpdater } = await loadPlugin()
    const downloaded = await CapacitorUpdater.download({
      url: bundle.url,
      version: String(bundle.version),
      checksum: bundle.sha256,
    })
    if (downloaded.checksum.toLowerCase() !== bundle.sha256) {
      await savePref(STAGED_KEY, String(bundle.version))
      await CapacitorUpdater.delete({ id: downloaded.id })
      return 'rejected'
    }
    await CapacitorUpdater.next({ id: downloaded.id })
    await CapacitorUpdater.setMultiDelay({ delayConditions: [{ kind: 'kill' }] })
    await savePref(STAGED_KEY, String(bundle.version))
    return 'staged'
  } catch (error) {
    console.error(error)
    return 'failed'
  }
}
