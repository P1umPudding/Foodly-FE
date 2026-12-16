// The Android app next to the web build (#560, docs/deployment.md §7): deploy-fe.sh puts /app/foodly.apk and
// /app/version.json beside the SPA. Same origin and no bearer, so plain fetch. Before the first APK release Pages
// answers with the SPA's index.html, which res.json() rejects like any other failure.

export interface AppRelease {
  versionName: string
  /** Bytes of foodly.apk. */
  size: number
}

export const APK_URL = `${import.meta.env.BASE_URL}app/foodly.apk`
const VERSION_URL = `${import.meta.env.BASE_URL}app/version.json`

export async function fetchAppRelease(): Promise<AppRelease> {
  // no-cache like its header: a stale size after a release would be wrong.
  const res = await fetch(VERSION_URL, { cache: 'no-cache', credentials: 'omit' })
  if (!res.ok) throw new Error(`version.json: HTTP ${res.status}`)
  const data = (await res.json()) as Partial<AppRelease> | null
  if (typeof data?.versionName !== 'string' || typeof data.size !== 'number' || !(data.size > 0)) {
    throw new Error('version.json: unerwarteter Inhalt')
  }
  return { versionName: data.versionName, size: data.size }
}
