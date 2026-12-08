import { useCallback, useSyncExternalStore } from 'react'
import {
  loadOfflineSettings,
  offlineSettingsSnapshot,
  saveOfflineSettings,
  subscribeOfflineSettings,
} from '../api/offline'
import type { OfflineSettings } from '../api/offline'

export function useOfflineSettings() {
  const settings = useSyncExternalStore(subscribeOfflineSettings, offlineSettingsSnapshot)
  // Merges onto what is stored now, not onto this render's value, so two updates before a re-render both land.
  // Saving stays out of any state updater: it notifies other components, which must not happen while rendering.
  const update = useCallback(
    (patch: Partial<OfflineSettings>) => saveOfflineSettings({ ...loadOfflineSettings(), ...patch }),
    [],
  )
  return [settings, update] as const
}
