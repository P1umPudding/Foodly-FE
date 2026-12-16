// Recipe images for offline reading, per the „Bilder speichern“ setting. Fetched like the <img> would (plain GET,
// public route); offline the components get an object URL of the stored copy instead.
import { connectionType } from '../../native/network'
import { imageType, recipeImageSrc } from '../assets'
import type { ImageRef, Recipe } from '../protocol'
import { cacheImage, readCachedImage } from './cache'
import { offlineKeys } from './db'
import { loadOfflineSettings } from './settings'

export async function mayCacheImages(): Promise<boolean> {
  const { images } = loadOfflineSettings()
  return images === 'always' || (images === 'wifi' && (await connectionType()) === 'wifi')
}

export async function cacheRecipeImages(recipe: Recipe): Promise<void> {
  const all: ImageRef[] = recipe.mainImage ? [recipe.mainImage, ...recipe.images] : recipe.images
  if (!all.length || !(await mayCacheImages())) return
  // The keys alone say what is there (#420); a recipe can name the same image twice, hence the additions below. An
  // image evicted while this runs is fetched again by the next sync.
  const cached = new Set(await offlineKeys('images'))
  for (const image of all) {
    if (cached.has(image.hash)) continue
    try {
      const res = await fetch(recipeImageSrc(image))
      if (!res.ok) continue
      const blob = await res.blob()
      const data = await blob.arrayBuffer()
      const type = imageType(blob.type, new Uint8Array(data))
      if (!type) continue
      // „Nur Bilder löschen“ may have switched images off while this fetched; nothing may land after its clear.
      if (loadOfflineSettings().images === 'off') return
      await cacheImage(image.hash, { type, data })
      cached.add(image.hash)
    } catch {
      // One missing image doesn't stop the rest; the next sync retries.
    }
  }
}

// One object URL per hash for the whole session (never revoked: a handful at most).
const urls = new Map<string, Promise<string | null>>()

// After „Nur Bilder löschen“: the next lookup reads the emptied store, so offline the placeholder shows. Not revoked:
// a mounted image may still hold its URL, and would break instead of keeping its picture until it remounts.
export function forgetOfflineImageUrls(): void {
  urls.clear()
}

export function offlineImageUrl(hash: string): Promise<string | null> {
  let url = urls.get(hash)
  if (!url) {
    url = readCachedImage(hash).then(
      (image) => {
        // Checked again here: copies stored before the check went in kept whatever type the server sent.
        const type = image ? imageType(image.type, new Uint8Array(image.data)) : null
        return image && type ? URL.createObjectURL(new Blob([image.data], { type })) : null
      },
      () => null,
    )
    // A miss is retried later: the image may still arrive with the next sync.
    void url.then((u) => u === null && urls.delete(hash))
    urls.set(hash, url)
  }
  return url
}
