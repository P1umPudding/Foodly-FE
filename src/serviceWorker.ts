// Registers public/sw.js, the app-shell cache (#539, docs/native.md "Web-App installieren"), and reports a waiting new
// version for the "Neue Version verfügbar" toast (UpdateToast). Web production build only: the guard reads
// import.meta.env directly so Vite drops the rest from `--mode native` builds; dev and tests return early.

import { isNative } from './native/platform'

type Listener = () => void

let waiting: ServiceWorker | null = null
// An object, so tests can replace it: jsdom's location.reload can't be stubbed.
export const page = { reload: () => window.location.reload() }
const listeners = new Set<Listener>()

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || import.meta.env.MODE === 'native') return
  if (isNative() || !('serviceWorker' in navigator)) return
  const container = navigator.serviceWorker
  // The first install claims an uncontrolled page: no reload. A switch away from a running version reloads every tab,
  // so none keeps running the old code against the new cache. Tracked per change, not once: a tab that started
  // uncontrolled (first visit) is controlled by the time an update arrives.
  let controlled = !!container.controller
  let reloading = false
  container.addEventListener('controllerchange', () => {
    const wasControlled = controlled
    controlled = true
    if (!wasControlled || reloading) return
    reloading = true
    page.reload()
  })
  const register = () => {
    container
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then(watchForUpdates)
      .catch((error: unknown) => console.error(error))
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

// A worker that finished installing while another one controls the page is a new version (no controller: the very
// first install, nothing to update).
function watchForUpdates(registration: ServiceWorkerRegistration): void {
  const offer = (worker: ServiceWorker | null) => {
    if (worker && navigator.serviceWorker.controller) setWaiting(worker)
  }
  offer(registration.waiting)
  registration.addEventListener('updatefound', () => {
    const installing = registration.installing
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'installed') offer(installing)
    })
  })
  // An installed app can stay open for days; look for a new version whenever it comes back to the foreground.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') registration.update().catch(() => {})
  })
}

function setWaiting(worker: ServiceWorker | null): void {
  waiting = worker
  listeners.forEach((listener) => listener())
}

export function updateAvailable(): boolean {
  return waiting !== null
}

export function subscribeUpdate(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// The worker activates, `controllerchange` fires and every tab reloads onto the new version.
export function applyUpdate(): void {
  waiting?.postMessage({ type: 'SKIP_WAITING' })
}
