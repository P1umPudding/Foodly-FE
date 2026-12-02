// Recipe images for offline reading, per the „Bilder speichern“ setting. Fetched like the <img> would (plain GET,
// public route); offline the components get an object URL of the stored copy instead.
import { connectionType } from '../../native/network'
import { recipeImageSrc } from '../assets'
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
      await cacheImage(image.hash, { type: blob.type, data: await blob.arrayBuffer() })
      cached.add(image.hash)
    } catch {
      // One missing image doesn't stop the rest; the next sync retries.
    }
  }
}

// One object URL per hash for the whole session (never revoked: a handful at most).
const urls = new Map<string, Promise<string | null>>()

export function offlineImageUrl(hash: string): Promise<string | null> {
  let url = urls.get(hash)
  if (!url) {
    url = readCachedImage(hash).then(
      (image) => (image ? URL.createObjectURL(new Blob([image.data], { type: image.type })) : null),
      () => null,
    )
    // A miss is retried later: the image may still arrive with the next sync.
    void url.then((u) => u === null && urls.delete(hash))
    urls.set(hash, url)
  }
  return url
}
