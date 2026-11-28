import { useSyncExternalStore } from 'react'
import { foodly } from '../api'

// True while the app reads from the offline cache (offline mode on and no network).
export function useOffline(): boolean {
  return useSyncExternalStore(foodly.offline.subscribe, foodly.offline.isOffline)
}

// Whether offline mode is switched on at all (the settings live per device).
export function useOfflineEnabled(): boolean {
  return useSyncExternalStore(foodly.offline.subscribe, foodly.offline.enabled)
}
