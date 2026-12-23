import { useSyncExternalStore } from 'react'
import { foodly } from '../api'

// True while the app reads from the offline cache (offline mode on and no network).
export function useOffline(): boolean {
  return useSyncExternalStore(foodly.offline.subscribe, foodly.offline.isOffline)
}

// No network at all, also with offline mode switched off (useOffline is false then): for actions that only work online
// and would otherwise fail halfway.
export function useDisconnected(): boolean {
  return useSyncExternalStore(foodly.offline.subscribe, () => foodly.offline.isOffline() || navigator.onLine === false)
}

// Whether offline mode is switched on at all (the settings live per device).
export function useOfflineEnabled(): boolean {
  return useSyncExternalStore(foodly.offline.subscribe, foodly.offline.enabled)
}

// Changes made offline that wait for upload, and the last upload error (O3).
export function useOfflineQueue() {
  return useSyncExternalStore(foodly.offline.subscribeQueue, foodly.offline.queueState)
}

// The ticks on shopping lists among them, by item (#827).
export function useQueuedTicks() {
  return useSyncExternalStore(foodly.offline.subscribeTicks, foodly.offline.queuedTicks)
}

export const pendingLabel = (n: number) => (n === 1 ? '1 Änderung wartet' : `${n} Änderungen warten`)

// Offline changes the server rejected (O4), newest last.
export function useOfflineConflicts() {
  return useSyncExternalStore(foodly.offline.subscribeConflicts, foodly.offline.conflicts)
}
