// Guard for `vite build --mode native`: the app in the native shell has no dev proxy and runs under its own origin,
// so it needs mock data or an absolute backend URL. Lives in src/ (not vite.config.ts) so tsc and vitest cover it.

import { previewBase } from './previewBase'

export interface NativeEnv {
  VITE_MOCK?: string
  VITE_API_URL?: string
  VITE_APP_URL?: string
}

// The Capacitor shell serves dist/ from its own root, never under the preview sub-path.
export function buildBase(mode: string, previewBaseEnv: string | undefined): string {
  return mode === 'native' ? '/' : previewBase(previewBaseEnv)
}

// Also used at runtime for VITE_APP_URL (src/lib/shareLink.ts).
export function absoluteHttpUrl(raw: string | undefined): URL | null {
  const trimmed = raw?.trim() ?? ''
  if (!URL.canParse(trimmed)) return null
  const url = new URL(trimmed)
  return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
}

const isLoopback = (url: URL) => url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\./.test(url.hostname)

function restUrl(env: NativeEnv): URL | null {
  return env.VITE_MOCK === '1' ? null : absoluteHttpUrl(env.VITE_API_URL)
}

export function nativeEnvError(env: NativeEnv): string | null {
  if (env.VITE_MOCK === '1') return null
  if (!restUrl(env)) {
    return (
      'Native build needs VITE_MOCK=1 (default from .env.native) or an absolute VITE_API_URL. ' +
      'For a REST build create .env.native.local with VITE_MOCK= and VITE_API_URL=https://…/api/v1 (docs/native.md).'
    )
  }
  // Shared recipe links (#513) must point at the web app, never at the shell's own capacitor:// or localhost origin.
  // Unlike a localhost backend (a valid simulator test), a localhost link is useless to whoever receives it.
  const appUrl = absoluteHttpUrl(env.VITE_APP_URL)
  if (!appUrl || isLoopback(appUrl)) {
    return (
      'Native REST build needs an absolute, non-localhost VITE_APP_URL (the web app, for shared links). ' +
      'Add VITE_APP_URL=https://… to .env.native.local (docs/native.md).'
    )
  }
  return null
}

// Warnings, not errors: both cases are valid for a local test (the iOS simulator reaches the Mac via localhost).
export function nativeEnvWarnings(env: NativeEnv): string[] {
  const url = restUrl(env)
  if (!url) return []
  const warnings: string[] = []
  if (url.protocol === 'http:') {
    // The committed androidScheme is https, so Android blocks an http:// backend as mixed content.
    warnings.push('Native build with an http:// VITE_API_URL: only works with androidScheme "http" (LAN test).')
  }
  if (isLoopback(url)) {
    warnings.push('Native build with a localhost VITE_API_URL: on a device that is the device itself (docs/native.md).')
  }
  return warnings
}
