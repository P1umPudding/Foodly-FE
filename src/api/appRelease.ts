// The Android app next to the web build (#560, docs/deployment.md §7): deploy-fe.sh puts /app/foodly.apk and
// /app/version.json beside the SPA. Same origin and no bearer, so plain fetch.
import { isReleaseVersion } from '../buildVersion'

export interface AppRelease {
  versionName: string
  /** Bytes of foodly.apk. */
  size: number
}

// No APK on the server: a deploy without /app/ (deploy-fe.sh by hand before the first release) or the Skaile preview.
// Pages' _redirects then answers /app/* with the SPA's index.html, so a download link would save that page as
// foodly.apk.
export class AppNotReleasedError extends Error {
  constructor() {
    super('Keine App-Version auf dem Server')
    this.name = 'AppNotReleasedError'
  }
}

export const APK_URL = `${import.meta.env.BASE_URL}app/foodly.apk`
const VERSION_URL = `${import.meta.env.BASE_URL}app/version.json`

export async function fetchAppRelease(): Promise<AppRelease> {
  // no-cache like its header: a stale size after a release would be wrong.
  const res = await fetch(VERSION_URL, { cache: 'no-cache', credentials: 'omit' })
  if (res.status === 404 || res.headers.get('Content-Type')?.includes('text/html')) throw new AppNotReleasedError()
  if (!res.ok) throw new Error(`version.json: HTTP ${res.status}`)
  const data = (await res.json()) as Partial<AppRelease> | null
  if (typeof data?.versionName !== 'string' || typeof data.size !== 'number' || !(data.size > 0)) {
    throw new Error('version.json: unerwarteter Inhalt')
  }
  return { versionName: data.versionName, size: data.size }
}

// „Nach Updates suchen“ in the app (#562). The app runs under its own origin (https://localhost), so it reads the
// release from the web app at VITE_APP_URL; version.json allows any origin (src/securityHeaders.ts). HTTPS only: an
// APK fetched over http could be swapped on the way (Android still checks the signature, but the user would be asked
// to install whatever came).
export interface LatestApp {
  versionName: string
  versionCode: number
  /** The oldest native shell the current web bundle runs in (#563). */
  minShellVersion: number
}

export type AppUpdate =
  | { status: 'current' }
  | { status: 'available'; versionName: string; apkUrl: string; installedVersionName: string | null }
  | { status: 'offline' }

export interface ReleaseUrls {
  versionUrl: string
  apkUrl: string
}

export function releaseUrls(base: string | null): ReleaseUrls | null {
  if (base === null || !base.startsWith('https://')) return null
  return { versionUrl: `${base}/app/version.json`, apkUrl: `${base}/app/foodly.apk` }
}

const CHECK_TIMEOUT_MS = 15_000

export async function fetchLatestApp(versionUrl: string): Promise<unknown> {
  const res = await fetch(versionUrl, {
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  })
  // A Cloudflare challenge (403, an HTML page) or the SPA's index.html where no APK was released lands here too.
  if (!res.ok) throw new Error(`version.json: HTTP ${res.status}`)
  if (res.headers.get('Content-Type')?.includes('text/html')) throw new AppNotReleasedError()
  return res.json()
}

const isVersion = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0

export function parseLatestApp(data: unknown): LatestApp {
  const { versionName, versionCode, minShellVersion } = (data ?? {}) as Partial<LatestApp>
  if (typeof versionName !== 'string' || !versionName || !isVersion(versionCode)) {
    throw new Error('version.json: unerwarteter Inhalt')
  }
  // A version.json from before live updates has no minShellVersion: every new release needed a new APK then.
  return { versionName, versionCode, minShellVersion: isVersion(minShellVersion) ? minShellVersion : versionCode }
}

// Offline is a state, not a failure: the profile shows a hint. A failed request while the device reports a connection
// (a server error, a challenge without CORS headers, a timeout) stays an error.
export interface InstalledApp {
  /** versionCode of the installed APK. */
  build: number
  versionName: string | null
}

export async function checkAppUpdate(
  installed: InstalledApp,
  urls: ReleaseUrls,
  loadLatest: () => Promise<unknown>,
): Promise<AppUpdate> {
  if (!navigator.onLine) return { status: 'offline' }
  let data: unknown
  try {
    data = await loadLatest()
  } catch (error) {
    if (!navigator.onLine) return { status: 'offline' }
    // No APK on the server (yet): nothing newer than the installed app.
    if (error instanceof AppNotReleasedError) return { status: 'current' }
    throw error
  }
  const latest = parseLatestApp(data)
  // Since live updates (#563) a newer web bundle reaches the app without a new APK; the APK is only offered when the
  // current bundle needs a newer shell than the installed one.
  return latest.minShellVersion > installed.build
    ? {
        status: 'available',
        versionName: latest.versionName,
        apkUrl: urls.apkUrl,
        installedVersionName: installed.versionName,
      }
    : { status: 'current' }
}

// „Update: 0.5.0 → 0.6.0“ (#736) from installed APK to new one. A version.json or an installed APK from before release
// versions (versionName `JJJJ.MM.TT-<kurz-sha>`) keeps the old text. „Installed“ is the APK the update replaces, not a
// newer live-updated bundle inside it.
export function updateLabel(installed: string | null, latest: string): string {
  // Equal versions: a shell change within one release (android/shell-version raised without a version bump).
  return isReleaseVersion(installed) && isReleaseVersion(latest) && installed !== latest
    ? `Update: ${installed} → ${latest}`
    : `Update auf ${latest}`
}

// The server's release version from GET /health (Backend #735); null for a server from before it.
export function parseServerVersion(health: unknown): string | null {
  const version = (health as { version?: unknown } | null)?.version
  return typeof version === 'string' && version.trim() ? version.trim() : null
}

// Live updates of the web bundle (#563, docs/native.md): build-apk.sh puts the native build's web part beside the APK
// as /app/bundle-<bundleVersion>.zip and describes it in version.json.
export interface LiveBundle {
  /** The release's versionCode. */
  bundleVersion: number
  url: string
  sha256: string
  minShellVersion: number
}

// null: a version.json from before live updates, or one this app can't trust (no https, no proper sha256).
export function parseLiveBundle(data: unknown): LiveBundle | null {
  const { bundleVersion, bundleUrl, bundleSha256, minShellVersion } = (data ?? {}) as Record<string, unknown>
  if (!isVersion(bundleVersion) || !isVersion(minShellVersion)) return null
  if (typeof bundleUrl !== 'string' || !bundleUrl.startsWith('https://')) return null
  if (typeof bundleSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(bundleSha256)) return null
  return { bundleVersion, url: bundleUrl, sha256: bundleSha256, minShellVersion }
}

export interface BundleState {
  /** versionCode of the installed APK. */
  shell: number
  /** bundleVersion of the running web bundle. */
  active: number
  /** The last bundleVersion this app downloaded and queued, whether it then started or was rolled back. */
  staged: number | null
}

// 'shell-too-old': the bundle needs a newer APK; „Nach Updates suchen“ offers it (checkAppUpdate, same rule).
export type LiveUpdateDecision =
  | { action: 'none' }
  | { action: 'shell-too-old' }
  | { action: 'download'; bundle: LiveBundle }

export function decideLiveUpdate(bundle: LiveBundle | null, state: BundleState): LiveUpdateDecision {
  if (!bundle || bundle.bundleVersion <= state.active) return { action: 'none' }
  if (bundle.minShellVersion > state.shell) return { action: 'shell-too-old' }
  // Queued already, or tried and rolled back (or discarded for a wrong sha256): never again, only a newer release.
  if (state.staged !== null && bundle.bundleVersion <= state.staged) return { action: 'none' }
  return { action: 'download', bundle }
}
