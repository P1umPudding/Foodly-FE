// The live update at start (#563): in the background, version.json from the web app, then maybe one bundle download.
// Silent: offline, a failed request or a failed download do nothing and show nothing. A bundle that needs a newer APK
// is left to „Nach Updates suchen“ (src/hooks/useAppUpdate.ts), which offers the APK under the same rule.
import { appUrl } from '../lib/shareLink'
import { nativeAppBuild } from '../native/appInfo'
import { activeBundleVersion, liveUpdatesEnabled, stageBundle, stagedBundleVersion } from '../native/liveUpdate'
import { decideLiveUpdate, fetchLatestApp, parseLiveBundle, releaseUrls, type LiveUpdateDecision } from './appRelease'

export async function runLiveUpdate(): Promise<LiveUpdateDecision['action'] | null> {
  const urls = releaseUrls(appUrl())
  const active = activeBundleVersion()
  if (!liveUpdatesEnabled() || !urls || active === null || !navigator.onLine) return null
  try {
    const [data, shell, staged] = await Promise.all([
      fetchLatestApp(urls.versionUrl),
      nativeAppBuild(),
      stagedBundleVersion(),
    ])
    if (shell === null) return null
    const decision = decideLiveUpdate(parseLiveBundle(data), { shell, active, staged })
    if (decision.action === 'download') {
      const { bundleVersion: version, url, sha256 } = decision.bundle
      await stageBundle({ version, url, sha256 })
    }
    return decision.action
  } catch (error) {
    // Offline is expected; anything else is only logged (a challenge page, a server error, a timeout).
    if (navigator.onLine) console.error(error)
    return null
  }
}
