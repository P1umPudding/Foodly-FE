// „App installieren“ in the profile (#561). Chrome and Edge fire beforeinstallprompt once, usually right after the
// page loads and long before the profile mounts, so main.tsx starts listening at boot and the event waits here.
import { useSyncExternalStore } from 'react'
import { installTarget, type InstallTarget } from '../lib/installTarget'
import { isNative } from '../native/platform'

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<unknown>
}

let deferred: BeforeInstallPromptEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

export function captureInstallPrompt(): () => void {
  const onPrompt = (event: Event) => {
    // Needed to call prompt() later. It also keeps Chrome's mini-infobar away, on Android too: there the profile offers
    // the APK; the PWA stays installable from Chrome's menu.
    event.preventDefault()
    deferred = event as BeforeInstallPromptEvent
    notify()
  }
  const onInstalled = () => {
    deferred = null
    notify()
  }
  window.addEventListener('beforeinstallprompt', onPrompt)
  window.addEventListener('appinstalled', onInstalled)
  return () => {
    window.removeEventListener('beforeinstallprompt', onPrompt)
    window.removeEventListener('appinstalled', onInstalled)
    deferred = null
  }
}

// A prompt works once, accepted or not. Chrome fires a fresh event only on the next page load, so after „Abbrechen“
// the section stays hidden until then.
export async function promptInstall(): Promise<void> {
  const event = deferred
  if (!event) return
  deferred = null
  notify()
  try {
    await event.prompt()
  } catch (error) {
    console.error(error)
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const hasPrompt = () => deferred !== null

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function useInstallTarget(): InstallTarget | null {
  const prompt = useSyncExternalStore(subscribe, hasPrompt, hasPrompt)
  return installTarget({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    native: isNative(),
    standalone: isStandalone(),
    hasPrompt: prompt,
  })
}
