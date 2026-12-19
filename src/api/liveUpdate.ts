// The live update at start (#563): in the background, version.json from the web app, then maybe one bundle download.
// Silent: offline, a failed request or a failed download do nothing and show nothing. A bundle that needs a newer APK
// is left to „Nach Updates suchen“ (src/hooks/useAppUpdate.ts), which offers the APK under the same rule. Since #794
// „Nach Updates suchen“ also shows this download: the daily check waits for it (atStartDownload), a tap on the button
// joins one still running (downloadLiveBundle), so one start never fetches a version twice.
import { appUrl } from '../lib/shareLink'
import { nativeAppBuild } from '../native/appInfo'
import {
  activeBundleVersion,
  liveUpdatesEnabled,
  stageBundle,
  stagedBundleVersion,
  type StageResult,
} from '../native/liveUpdate'
import {
  decideLiveUpdate,
  fetchLatestApp,
  parseLiveBundle,
  releaseUrls,
  type LiveBundle,
  type LiveUpdateDecision,
} from './appRelease'

let inFlight: { version: number; result: Promise<StageResult> } | null = null

// One download per version at a time: a second caller gets the running one's result.
export function downloadLiveBundle(bundle: LiveBundle): Promise<StageResult> {
  if (inFlight?.version === bundle.bundleVersion) return inFlight.result
  const { bundleVersion: version, url, sha256 } = bundle
  const result = stageBundle({ version, url, sha256 }).finally(() => {
    if (inFlight?.result === result) inFlight = null
  })
  inFlight = { version, result }
  return result
}

export interface StartDownload {
  version: number
  result: StageResult
}

let atStart: Promise<StartDownload | null> | null = null

// The start's own download, with its version; null before runLiveUpdate ran or when it downloaded nothing.
export async function atStartDownload(): Promise<StartDownload | null> {
  return atStart
}

export function runLiveUpdate(): Promise<LiveUpdateDecision['action'] | null> {
  let settle: (result: StartDownload | null) => void = () => {}
  atStart = new Promise((resolve) => (settle = resolve))
  return checkAtStart(settle).finally(() => settle(null))
}

async function checkAtStart(
  settle: (result: StartDownload | null) => void,
): Promise<LiveUpdateDecision['action'] | null> {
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
      const { bundle } = decision
      settle({ version: bundle.bundleVersion, result: await downloadLiveBundle(bundle) })
    }
    return decision.action
  } catch (error) {
    // Offline is expected; anything else is only logged (a challenge page, a server error, a timeout).
    if (navigator.onLine) console.error(error)
    return null
  }
}

// Tests only: module state.
export function resetLiveUpdateForTests() {
  inFlight = null
  atStart = null
}
