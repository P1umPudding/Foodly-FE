// "Neue Version verfügbar" once a new app version has installed in the background (#539, src/serviceWorker.ts).
// Stays until clicked: without the click the new version takes over on the next start.
import { useEffect, useSyncExternalStore } from 'react'
import { toast } from '@postxl/ui-components'
import { applyUpdate, subscribeUpdate, updateAvailable } from '../../serviceWorker'

export function UpdateToast() {
  const available = useSyncExternalStore(subscribeUpdate, updateAvailable)
  useEffect(() => {
    if (!available) return
    toast('Neue Version verfügbar', {
      id: 'app-update',
      duration: Infinity,
      action: { label: 'Neu laden', onClick: applyUpdate },
    })
  }, [available])
  return null
}
