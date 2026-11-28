// Starts the offline sync at app start (sign-in) and on every reconnect; foodly.offline.sync skips itself when
// offline mode is off, in the background or on a connection the settings exclude.
import { useEffect } from 'react'
import { foodly } from '../../api'

export function OfflineSync() {
  useEffect(() => {
    const sync = () => void foodly.offline.sync().catch(() => {})
    sync()
    window.addEventListener('online', sync)
    return () => window.removeEventListener('online', sync)
  }, [])
  return null
}
