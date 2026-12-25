// „Daten laden“: upload waiting changes first (O3), then refresh the catalogs that changed (ETag, #626)
// and the cached recipes that changed (#625): one request for the server's versions, then only the recipes whose copy
// differs. Only in the
// foreground, online, with offline mode on and the network the „Hochladen“ / „Laden“ settings allow. The fetchers
// are the live ones from index.ts (passed in, so this file never imports it): a sync must neither count as opening
// a recipe nor fall back to the cache. Free places below „Rezepte offline“ are then filled with recipes the device
// doesn't hold yet (#556).
import { connectionType } from '../../native/network'
import { NetworkError } from '../http'
import type {
  PaginatedRecipes,
  Recipe,
  RecipeAccessRight,
  RecipeId,
  RecipeSearchQuery,
  RecipeSyncState,
} from '../protocol'
import {
  cacheRecipe,
  dropCatalogTag,
  enforceOfflineLimits,
  listCachedRecipes,
  offlineRecipeStats,
  patchCachedRecipe,
  readCatalogTag,
  remeasureCachedRecipe,
  removeCachedRecipe,
  writeCatalog,
} from './cache'
import { isRemovedError } from './conflicts'
import { offlineGet, offlinePut } from './db'
import { cacheRecipeImages } from './images'
import { ensureQueueLoaded, hasPendingCategoryOps, hasPendingOps, isTempId, pendingRecipeIds } from './queue'
import { loadOfflineSettings, type Transfer } from './settings'

export type SyncDeps = {
  getRecipe: (id: RecipeId) => Promise<Recipe>
  // Asked with the ETag of the stored copy; null: that copy is current (304).
  catalogs: Record<string, (etag?: string) => Promise<{ value: unknown; etag: string | null } | null>>
  // The server's versions. Without it every cached recipe is loaded.
  getSyncState?: () => Promise<RecipeSyncState[]>
  // The running build: another one than at the last full sync asks for a new one.
  appVersion?: string
  // False once the user this sync runs for is no longer signed in; the sync then stops without writing.
  isCurrent?: () => boolean
  // The live search, for filling free places. Without it nothing is filled.
  searchRecipes?: (query: RecipeSearchQuery, page: number) => Promise<PaginatedRecipes>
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

// Every cached recipe and catalog is loaded once a day and after an app update, whatever versions and ETags say, so a
// copy that went wrong for any reason heals by itself.
const FULL_SYNC_MS = 24 * 60 * 60 * 1000
type FullSync = { at: number; appVersion?: string }
const fullSyncKey = (userId: number) => `${userId}:fullSync`

async function fullSyncDue(userId: number, appVersion: string | undefined): Promise<boolean> {
  const last = await offlineGet<FullSync>('meta', fullSyncKey(userId))
  if (!last || last.appVersion !== appVersion) return true
  const age = Date.now() - last.at
  // Negative: the device's clock was set back.
  return age < 0 || age >= FULL_SYNC_MS
}

let running: { userId: number; pass: Promise<SyncResult> } | null = null

export function syncOffline(userId: number, deps: SyncDeps): Promise<SyncResult> {
  // Before the guard: a sync already running must not swallow the upload (flushQueue joins or adds a pass).
  const { upload } = deps
  if (upload)
    void canUpload()
      .then((ok) => ok && upload())
      .catch(() => {})
  // Guard before the async connection check: a trigger meanwhile joins the pass, and a newer change event wins there.
  if (running?.userId === userId) return running.pass
  // The previous user's pass stops at its next step; this one must not count as its result.
  const previous = running?.pass
  const pass = (async () => {
    await previous?.catch(() => {})
    return runSync(userId, deps)
  })().finally(() => {
    if (running?.pass === pass) running = null
  })
  running = { userId, pass }
  return pass
}

async function runSync(userId: number, deps: SyncDeps): Promise<SyncResult> {
  const { upload, isCurrent = () => true } = deps
  if (!isCurrent() || !(await canSync())) return 'skipped'
  // Joins the upload started by syncOffline (one at a time): local edits must reach the server before the download.
  if (upload && (await canUpload())) await upload().catch(() => {})
  await ensureQueueLoaded(userId)
  const fullSync = await fullSyncDue(userId, deps.appVersion)
  for (const [name, load] of Object.entries(deps.catalogs)) {
    // The local category lists hold assignments still waiting for upload.
    if (name === 'categories' && hasPendingCategoryOps()) {
      // Not checked by this full sync, so the next sync must load it.
      if (fullSync) await dropCatalogTag(userId, name).catch(() => {})
      continue
    }
    try {
      const etag = fullSync ? undefined : await readCatalogTag(userId, name)
      let answer = await load(etag)
      // „Unchanged“ counts only for the copy asked about: it may have been cleared or changed meanwhile.
      if (!answer && isCurrent() && (await readCatalogTag(userId, name)) !== etag) answer = await load()
      if (!isCurrent()) return 'skipped'
      if (answer) await writeCatalog(userId, name, answer.value, answer.etag)
    } catch {
      // Keep the old copy. One the full sync couldn't replace must not pass for current next time.
      if (fullSync && isCurrent()) await dropCatalogTag(userId, name).catch(() => {})
    }
  }
  if (!isCurrent()) return 'skipped'
  // Recipes with changes still waiting keep their local state; temp ids don't exist on the server.
  await ensureQueueLoaded(userId)
  const pending = pendingRecipeIds()
  const compared = await refreshCachedRecipes(userId, deps, pending, fullSync)
  if (!isCurrent()) return 'skipped'
  const { limitMb, maxRecipes } = loadOfflineSettings()
  if (deps.searchRecipes)
    await fillFreePlaces(userId, deps, deps.searchRecipes, pending, maxRecipes, limitMb * 1_000_000)
  if (!isCurrent()) return 'skipped'
  await enforceOfflineLimits(limitMb * 1_000_000, maxRecipes)
  if (compared) await offlinePut('meta', syncedAtKey(userId), Date.now())
  return 'done'
}

// By equality of the server's values, never by time or order. A copy without a version (from before #625, or with a
// change made on this device) always differs.
const isUnchanged = (copy: Recipe, state: RecipeSyncState) =>
  copy.syncVersion === state.syncVersion && copy.myRole === state.myRole && copy.myAccessSince === state.myAccessSince

// Resolves to false when the connection broke before every copy was compared, so some may be as old as before.
async function refreshCachedRecipes(
  userId: number,
  deps: SyncDeps,
  pending: ReadonlySet<RecipeId>,
  fullSync: boolean,
): Promise<boolean> {
  const { isCurrent = () => true, isRemoved = isRemovedError } = deps
  // Listed before the versions are asked for: a recipe cached after that may be missing there without being gone.
  const copies = (await listCachedRecipes(userId)).filter((copy) => !isTempId(copy.id) && !pending.has(copy.id))
  let states: Map<RecipeId, RecipeSyncState> | null = null
  if (copies.length && deps.getSyncState && !fullSync) {
    try {
      states = new Map((await deps.getSyncState()).map((state) => [state.id, state]))
    } catch (e) {
      if (e instanceof NetworkError) return false
      // The versions can't be had: load everything, as if there were none.
    }
  }
  let reached = true
  for (const copy of copies) {
    if (!isCurrent()) return false
    // Edited, or replaced by a newer answer (opened, saved) since it was listed: this pass knows less about it. A
    // copy left as it is keeps its old version, so the next sync compares it again.
    const touched = (current: Recipe) => hasPendingOps([copy.id]) || current.syncVersion !== copy.syncVersion
    const remove = () => removeCachedRecipe(userId, copy.id, touched).catch(() => {})
    const state = states?.get(copy.id)
    // Removed on the server: the copy goes, pinned or not, so it can't keep showing a recipe the user no longer has
    // (#392). Its images follow with the limit check.
    if (states && !state) {
      await remove()
      continue
    }
    try {
      if (state && isUnchanged(copy, state)) {
        // Images may still be missing: a failed download, or „Bilder speichern“ allows them only now.
        await cacheRecipeImages(copy)
        await remeasureCachedRecipe(userId, copy.id)
        continue
      }
      const recipe = await deps.getRecipe(copy.id)
      if (!isCurrent()) return false
      await cacheRecipeImages(recipe)
      await cacheRecipe(userId, recipe, { onlyIfCached: true, unless: touched })
    } catch (e) {
      if (!isCurrent()) return false
      if (isRemoved(e)) await remove()
      else {
        // Anything else (offline, 5xx) keeps the old copy; the next sync tries again. A full sync ignored the versions,
        // so the copy loses its own: otherwise the next, comparing one could take it for current.
        if (!states) await patchCachedRecipe(userId, copy.id, {}, touched)
        if (e instanceof NetworkError) reached = false
      }
    }
  }
  // Not after a fallback for missing versions: the catalogs were still asked by ETag then.
  if (fullSync)
    await offlinePut('meta', fullSyncKey(userId), { at: Date.now(), appVersion: deps.appVersion } satisfies FullSync)
  return reached
}

const fillMissKey = (userId: number) => `${userId}:fillMiss`

// Own recipes first, then the shared ones (directly or through a group), newest first in each.
const FILL_ORDER: RecipeAccessRight[][] = [['owner'], ['editor', 'viewer']]

// Fills stop at the storage limit as well, and the one that crosses it is dropped again at once: a fill the limit
// check would evict would only be fetched again by every next sync. Its size is kept (the order is the same next
// time, so it is the next candidate again), and the fill only tries again once that much space is free. A failed
// search ends the fill; a failed recipe is skipped.
async function fillFreePlaces(
  userId: number,
  deps: SyncDeps,
  search: NonNullable<SyncDeps['searchRecipes']>,
  // Recipes with changes still waiting (e.g. deleted offline, upload not allowed on this network) stay as they are.
  pending: ReadonlySet<RecipeId>,
  maxRecipes: number | null,
  limitBytes: number,
): Promise<void> {
  const { ids, unpinned, totalBytes } = await offlineRecipeStats(userId)
  // Recipes with changes waiting count as pinned in the limit check, so here too.
  const counted = unpinned.filter((id) => !pending.has(id)).length
  let free = maxRecipes === null ? Infinity : maxRecipes - counted
  let bytes = totalBytes
  const missKey = fillMissKey(userId)
  const miss = (await offlineGet<number>('meta', missKey)) ?? 0
  if (bytes + miss > limitBytes) return
  const room = () => free > 0 && bytes < limitBytes
  try {
    for (const accessRights of FILL_ORDER) {
      let page: number | null = 1
      while (page !== null && room()) {
        const result: PaginatedRecipes = await search(
          { filters: { accessRights }, sort: { field: 'createdAt', order: 'desc' } },
          page,
        )
        for (const preview of result.items) {
          if (!room()) break
          if (ids.has(preview.id) || pending.has(preview.id)) continue
          ids.add(preview.id)
          try {
            const recipe = await deps.getRecipe(preview.id)
            await cacheRecipeImages(recipe)
            if (deps.isCurrent?.() === false) return
            // Deleted offline while this ran (and not uploaded yet): it must not come back.
            if (hasPendingOps([preview.id])) continue
            // Opened while this ran: that copy is newer, and it isn't the fill's to drop at the limit.
            let opened = false
            const added = await cacheRecipe(userId, recipe, { filled: true, unless: () => (opened = true) })
            if (opened) continue
            if (bytes + added > limitBytes) {
              await removeCachedRecipe(userId, preview.id)
              await offlinePut('meta', missKey, added)
              return
            }
            if (miss) await offlinePut('meta', missKey, 0)
            bytes += added
            free--
          } catch {
            // Skipped; the next sync tries again.
          }
        }
        page = result.cursor
      }
    }
  } catch {
    // The search failed (offline, 5xx): what was filled so far stays.
  }
}
