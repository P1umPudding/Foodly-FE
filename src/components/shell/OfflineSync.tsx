// Starts the offline sync at app start (sign-in), on every reconnect and natively on a switch to Wi-Fi (#362), which
// fires no `online` event; foodly.offline.sync skips itself when offline mode is off, in the background or on a
// connection the settings exclude. Waiting changes (O3) also upload when the backend becomes reachable again without an
// `online` event, and when the app comes back to the foreground.
import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from '@postxl/ui-components'
import { foodly } from '../../api'
import { useRefreshCategories } from '../../catalog/CatalogProvider'

// Detail and cook mode, not the editor: a new URL there would reload the recipe and replace the draft being typed.
// The editor keeps writing through the temp id, which the API resolves.
const ignore = () => {}
const TEMP_RECIPE_PATH = /^\/recipes\/(-\d+)(\/cook.*)?$/

export function OfflineSync() {
  const navigate = useNavigate()
  const location = useLocation()
  const refreshCategories = useRefreshCategories()

  useEffect(() => {
    const sync = () => void foodly.offline.sync().catch(() => {})
    sync()
    window.addEventListener('online', sync)
    const unsubscribe = foodly.offline.onConnectionTypeChange((type) => {
      if (type === 'wifi') sync()
    })
    return () => {
      window.removeEventListener('online', sync)
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    const upload = () => {
      if (foodly.offline.queueState().pending > 0) void foodly.offline.upload().catch(() => {})
    }
    let wasOffline = foodly.offline.isOffline()
    const unsubscribe = foodly.offline.subscribe(() => {
      const offline = foodly.offline.isOffline()
      if (wasOffline && !offline) upload()
      wasOffline = offline
    })
    const onVisible = () => {
      if (document.visibilityState === 'visible') upload()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  // Offline-created recipes get their real ids on upload; the category lists still hold the temp ones. A rejected
  // create or category change leaves them holding ids that will never exist.
  useEffect(() => {
    return foodly.offline.onQueueEvent((event) => {
      const touchesCategories = (k: string) => k === 'create' || k === 'categoryRecipe' || k === 'categoryRecipes'
      if (event.type === 'uploaded' && event.kinds.some(touchesCategories)) refreshCategories()
      if (event.type === 'conflict' && touchesCategories(event.kind)) refreshCategories()
    })
  }, [refreshCategories])

  useEffect(() => {
    return foodly.offline.onQueueEvent((event) => {
      if (event.type !== 'conflict') return
      // One toast for the whole upload: a later conflict replaces it instead of stacking up.
      toast.error(`„${event.conflict.name}“ wurde nicht übernommen`, {
        id: 'offline-conflict',
        description: event.conflict.message,
        action: { label: 'Ansehen', onClick: () => void navigate('/profile') },
      })
    })
  }, [navigate])

  // On the upload event and on any later visit of an old temp URL (history, links).
  useEffect(() => {
    const replaceTempUrl = () => {
      const match = TEMP_RECIPE_PATH.exec(location.pathname)
      if (!match) return
      const real = foodly.offline.resolveId(Number(match[1]))
      if (real !== Number(match[1]))
        void navigate(`/recipes/${real}${match[2] ?? ''}${location.search}`, { replace: true })
    }
    // After a reload the aliases load from the store first.
    let live = true
    void foodly.offline.loadQueue().then(() => live && replaceTempUrl(), ignore)
    const unsubscribe = foodly.offline.onQueueEvent((event) => {
      if (event.type === 'idChanged') replaceTempUrl()
    })
    return () => {
      live = false
      unsubscribe()
    }
  }, [location.pathname, location.search, navigate])

  return null
}
