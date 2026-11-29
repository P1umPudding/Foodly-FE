// „Daten laden“: refresh every cached recipe and the catalogs. Only in the foreground, online, with offline mode on
// and the network the „Laden“ setting allows. The fetchers are the live ones from index.ts (passed in, so this
// file never imports it): a sync must neither count as opening a recipe nor fall back to the cache.
import { connectionType } from '../../native/network'
import type { Recipe, RecipeId } from '../protocol'
import { cacheRecipe, enforceOfflineLimits, listCachedRecipes, writeCatalog } from './cache'
import { offlineGet, offlinePut } from './db'
import { cacheRecipeImages } from './images'
import { loadOfflineSettings } from './settings'

export type SyncDeps = {
  getRecipe: (id: RecipeId) => Promise<Recipe>
  catalogs: Record<string, () => Promise<unknown>>
}

export type SyncResult = 'done' | 'skipped'

export function canSync(): boolean {
  const settings = loadOfflineSettings()
  return (
    settings.enabled &&
    navigator.onLine !== false &&
    document.visibilityState === 'visible' &&
    (settings.download === 'mobile' || connectionType() === 'wifi')
  )
}

const syncedAtKey = (userId: number) => `${userId}:syncedAt`

export function readSyncedAt(userId: number): Promise<number | undefined> {
  return offlineGet<number>('meta', syncedAtKey(userId))
}

let running: Promise<SyncResult> | null = null

export function syncOffline(userId: number, deps: SyncDeps): Promise<SyncResult> {
  if (running) return running
  if (!canSync()) return Promise.resolve('skipped')
  running = (async () => {
    for (const [name, load] of Object.entries(deps.catalogs)) {
      try {
        await writeCatalog(userId, name, await load())
      } catch {
        // Keep the old copy.
      }
    }
    for (const cached of await listCachedRecipes(userId)) {
      try {
        const recipe = await deps.getRecipe(cached.id)
        await cacheRecipeImages(recipe)
        await cacheRecipe(userId, recipe, { onlyIfCached: true })
      } catch {
        // Gone or failing: the old copy stays until it is evicted.
      }
    }
    await enforceOfflineLimits(loadOfflineSettings().limitMb * 1_000_000)
    await offlinePut('meta', syncedAtKey(userId), Date.now())
    return 'done' as const
  })().finally(() => {
    running = null
  })
  return running
}
