/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** REST base URL (default `/api/v1`). */
  readonly VITE_API_URL?: string
  /** `'1'` answers every request from the in-browser mocks; any other value uses REST. */
  readonly VITE_MOCK?: string
  /** WebSocket endpoint, reserved for future live editing; not connected yet. */
  readonly VITE_WS_URL?: string
  /** The web app's absolute URL for shared links; required for a native REST build. Web default: the page origin. */
  readonly VITE_APP_URL?: string
  /** The release's versionCode; set only by scripts/build-apk.sh. Turns live updates on (src/native/liveUpdate.ts). */
  readonly VITE_BUNDLE_VERSION?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** Build version, `JJJJ.MM.TT-<kurz-sha>` or `dev` (vite.config.ts, src/buildVersion.ts). */
declare const __FOODLY_VERSION__: string

/** Release version from package.json, `X.Y.Z` (decision 0008, #736); `0.0.0` or `''` before releases had one. */
declare const __FOODLY_RELEASE__: string
