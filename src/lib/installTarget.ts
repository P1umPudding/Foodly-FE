// Which „App installieren“ hint the profile shows (#561). Pure, so every combination is testable; the caller reads
// the browser (useInstallTarget). Android gets the APK even when Chrome offers its own install prompt: the APK is the
// real app (offline, notifications), the prompt only a PWA.

export type InstallTarget = 'android' | 'ios' | 'prompt'

export interface InstallEnv {
  userAgent: string
  /** navigator.maxTouchPoints: iPadOS reports itself as a Mac and only the touch screen gives it away. */
  maxTouchPoints: number
  /** Inside the Capacitor shell. */
  native: boolean
  /** Already running as an installed PWA (display-mode: standalone, or iOS's navigator.standalone). */
  standalone: boolean
  /** The browser fired beforeinstallprompt and it is still unused. */
  hasPrompt: boolean
}

export function installTarget(env: InstallEnv): InstallTarget | null {
  if (env.native || env.standalone) return null
  if (/Android/i.test(env.userAgent)) return 'android'
  if (/iPhone|iPad|iPod/i.test(env.userAgent) || (/Macintosh/i.test(env.userAgent) && env.maxTouchPoints > 1)) {
    return 'ios'
  }
  return env.hasPrompt ? 'prompt' : null
}
