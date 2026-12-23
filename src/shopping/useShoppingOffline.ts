import { useEffect, useRef, useSyncExternalStore } from 'react'
import { foodly } from '../api'
import { useOffline } from '../hooks/useOffline'

const browserOffline = () => navigator.onLine === false

// The shopping page without network. Unlike elsewhere this also counts with offline mode off: the page then says that
// ticking needs it. `keepsLists`: lists are read and ticked from the device (#827).
export function useShoppingOffline(): { offline: boolean; keepsLists: boolean } {
  const reading = useOffline()
  const unplugged = useSyncExternalStore(foodly.offline.subscribe, browserOffline)
  const keepsLists = useSyncExternalStore(foodly.offline.subscribe, foodly.offline.listsOffline)
  return { offline: reading || unplugged, keepsLists }
}

/** Runs `retry` once the network is back. */
export function useOnReconnect(offline: boolean, retry: () => void): void {
  const was = useRef(offline)
  useEffect(() => {
    if (was.current && !offline) retry()
    was.current = offline
  }, [offline, retry])
}
