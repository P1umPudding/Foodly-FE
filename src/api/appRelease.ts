// The Android app next to the web build (#560, docs/deployment.md §7): deploy-fe.sh puts /app/foodly.apk and
// /app/version.json beside the SPA. Same origin and no bearer, so plain fetch.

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
}

export type AppUpdate =
  | { status: 'current' }
  | { status: 'available'; versionName: string; apkUrl: string }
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

export function parseLatestApp(data: unknown): LatestApp {
  const { versionName, versionCode } = (data ?? {}) as Partial<LatestApp>
  if (typeof versionName !== 'string' || !versionName || !Number.isInteger(versionCode) || versionCode! < 1) {
    throw new Error('version.json: unerwarteter Inhalt')
  }
  return { versionName, versionCode: versionCode! }
}

// Offline is a state, not a failure: the profile shows a hint. A failed request while the device reports a connection
// (a server error, a challenge without CORS headers, a timeout) stays an error.
export async function checkAppUpdate(
  installedBuild: number,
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
  return latest.versionCode > installedBuild
    ? { status: 'available', versionName: latest.versionName, apkUrl: urls.apkUrl }
    : { status: 'current' }
}
