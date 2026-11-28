import { useEffect, useState } from 'react'
import { foodly } from '../../api'
import { recipeImageSrc } from '../../api/assets'
import { useOffline } from '../../hooks/useOffline'
import type { ImageRef } from '../../api/protocol'

// Offline, the stored copy (an object URL) stands in for the network URL; without one the normal URL fails into
// the usual placeholder.
export function useRecipeImageSrc(image: ImageRef | null): string | null {
  const offline = useOffline()
  const hash = image?.hash ?? null
  const [stored, setStored] = useState<{ hash: string; url: string | null } | null>(null)
  useEffect(() => {
    if (!offline || hash === null) return
    let live = true
    void foodly.offline.imageUrl(hash).then((url) => live && setStored({ hash, url }))
    return () => {
      live = false
    }
  }, [offline, hash])
  if (image === null) return null
  if (offline && stored?.hash === image.hash && stored.url) return stored.url
  return recipeImageSrc(image)
}
