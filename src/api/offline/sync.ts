// „Daten laden“: upload waiting changes first (O3), then refresh every cached recipe and the catalogs. Only in the
// foreground, online, with offline mode on and the network the „Hochladen“ / „Laden“ settings allow. The fetchers
// are the live ones from index.ts (passed in, so this file never imports it): a sync must neither count as opening
// a recipe nor fall back to the cache.
import { connectionType } from '../../native/network'
import type { Recipe, RecipeId } from '../protocol'
import { cacheRecipe, enforceOfflineLimits, listCachedRecipes, removeCachedRecipe, writeCatalog } from './cache'
import { isRemovedError } from './conflicts'
import { offlineGet, offlinePut } from './db'
import { cacheRecipeImages } from './images'
import { ensureQueueLoaded, hasPendingCategoryOps, hasPendingOps, isTempId, pendingRecipeIds } from './queue'
import { loadOfflineSettings, type Transfer } from './settings'

export type SyncDeps = {
  getRecipe: (id: RecipeId) => Promise<Recipe>
  catalogs: Record<string, () => Promise<unknown>>
  upload?: () => Promise<unknown>
  // The server no longer hands the recipe out (deleted, or access withdrawn). Default: an ApiError 404 or 403.
  isRemoved?: (e: unknown) => boolean
}

export type SyncResult = 'done' | 'skipped'

async function allowed(transfer: (settings: ReturnType<typeof loadOfflineSettings>) => Transfer): Promise<boolean> {
  const settings = loadOfflineSettings()
  if (!settings.enabled || navigator.onLine === false || document.visibilityState !== 'visible') return false
  return transfer(settings) === 'mobile' || (await connectionType()) === 'wifi'
}

export const canSync = () => allowed((s) => s.download)
export const canUpload = () => allowed((s) => s.upload)

const syncedAtKey = (userId: number) => `${userId}:syncedAt`

export function readSyncedAt(userId: number): Promise<number | undefined> {
  return offlineGet<number>('meta', syncedAtKey(userId))
}

let running: Promise<SyncResult> | null = null

export function syncOffline(userId: number, deps: SyncDeps): Promise<SyncResult> {
  // Before the guard: a sync already running must not swallow the upload (flushQueue joins or adds a pass).
  const { upload } = deps
  if (upload)
    void canUpload()
      .then((ok) => ok && upload())
      .catch(() => {})
  // The connection check is async, so the guard is set first and the check runs inside the pass: a trigger arriving
  // meanwhile joins it, which is fine as connectionType() lets a newer change event win.
  if (running) return running
  running = (async () => {
    if (!(await canSync())) return 'skipped' as const
    // Joins the upload started above (one at a time): local edits must reach the server before the download.
    if (upload && (await canUpload())) await upload().catch(() => {})
    await ensureQueueLoaded(userId)
    for (const [name, load] of Object.entries(deps.catalogs)) {
      // The local category lists hold assignments still waiting for upload.
      if (name === 'categories' && hasPendingCategoryOps()) continue
      try {
        await writeCatalog(userId, name, await load())
      } catch {
        // Keep the old copy.
      }
    }
    // Recipes with changes still waiting keep their local state; temp ids don't exist on the server.
    await ensureQueueLoaded(userId)
    const pending = pendingRecipeIds()
    for (const cached of await listCachedRecipes(userId)) {
      if (isTempId(cached.id) || pending.has(cached.id)) continue
      try {
        const recipe = await deps.getRecipe(cached.id)
        await cacheRecipeImages(recipe)
        await cacheRecipe(userId, recipe, { onlyIfCached: true })
      } catch (e) {
        // Removed on the server: the copy goes, pinned or not, so it can't keep showing a recipe the user no longer
        // has (#392). Its images follow with the limit check below. Anything else (offline, 5xx) keeps the old copy.
        // An edit queued meanwhile keeps the copy; its upload decides.
        if ((deps.isRemoved ?? isRemovedError)(e) && !hasPendingOps([cached.id]))
          await removeCachedRecipe(userId, cached.id).catch(() => {})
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
