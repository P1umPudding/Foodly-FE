// Recipes kept for offline reading (O2): the recently opened ones plus pins, per user. Every write goes through one
// chain, so a write-through and a pin toggle at the same moment can't overwrite each other.
import { isNative } from '../../native/platform'
import { loadPref, savePref, withBridgeTimeout } from '../../native/storage'
import type { Recipe, RecipeId } from '../protocol'
import type { QueuedOp } from './queue'
import {
  clearOfflineImages,
  clearOfflineStore,
  offlineDelete,
  offlineDeleteImage,
  offlineEntries,
  offlineGet,
  offlineImageSize,
  offlineKeys,
  offlinePut,
  offlinePutAll,
  offlinePutImage,
  offlineUsage,
  sizeOf,
} from './db'
import type { OfflineUsage } from './db'
import { loadOfflineSettings } from './settings'

export type CachedRecipe = {
  userId: number
  recipe: Recipe
  lastOpened: number
  pinned: boolean
  // JSON plus the recipe's cached images, measured when written; the limit is enforced from this alone.
  bytes: number
}

export type CachedImage = { type: string; data: ArrayBuffer }

let chain: Promise<unknown> = Promise.resolve()
// Shared with queue.ts. Never call serial() from inside a serial step: it would wait for itself.
export function serial<T>(run: () => Promise<T>): Promise<T> {
  const next = chain.then(run)
  chain = next.catch(() => {})
  return next
}

// Strictly increasing, so recipes opened within one millisecond still have an order.
let lastStamp = 0
function stamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1)
  return lastStamp
}

const recipeKey = (userId: number, id: RecipeId) => `${userId}:${id}`
const catalogKey = (userId: number, name: string) => `${userId}:catalog:${name}`
const catalogTagKey = (userId: number, name: string) => `${userId}:catalogTag:${name}`

// The user the stored copy belongs to, kept beside the store: after an expiry or a reload there is no session to
// compare with, and the next one to sign in may be someone else. Natively in Preferences, since iOS may clear
// localStorage (#420); on the web in localStorage as before.
const OWNER_KEY = 'foodly.offline.owner'

const readLocalOwner = () => {
  try {
    return localStorage.getItem(OWNER_KEY)
  } catch {
    return null
  }
}
const writeLocalOwner = (userId: string | null) => {
  try {
    if (userId === null) localStorage.removeItem(OWNER_KEY)
    else localStorage.setItem(OWNER_KEY, userId)
  } catch {
    // Without Web Storage the store can't be told apart; reads still filter by user.
  }
}

// Never rejects and gives up after the bridge timeout: claim and clear run on the write chain, which a hanging bridge
// must not block. A save that timed out may still land later; at worst the next claim then empties the store once more.
async function saveOwnerPref(userId: string | null): Promise<boolean> {
  try {
    await withBridgeTimeout(savePref(OWNER_KEY, userId))
    return true
  } catch (error) {
    console.warn('Could not save the offline store owner', error)
    return false
  }
}

// A localStorage copy is always the newer one: natively it is only written when Preferences couldn't be, or it is the
// owner from before #420. Either way the claim's write that follows moves it over and drops the copy once that worked.
// Without an answer from the bridge and without a copy, no owner is known: the store is kept rather than risk
// emptying it (and its queued changes) for nothing; reads still filter by user.
async function readNativeOwner(): Promise<string | null> {
  const local = readLocalOwner()
  if (local !== null) return local
  try {
    return await withBridgeTimeout(loadPref(OWNER_KEY))
  } catch {
    return null
  }
}

// The localStorage copy is the fallback whenever Preferences can't be written, so the next read still agrees.
async function writeNativeOwner(userId: string | null): Promise<void> {
  const saved = await saveOwnerPref(userId)
  writeLocalOwner(saved ? null : userId)
}

// On the write chain, so a write still in flight can't put the previous user's entry back after the clear.
// `onCleared` runs in the same step, so in-memory state (the queue mirror) can't be written back in between.
export function clearOfflineCache(onCleared?: () => void): Promise<void> {
  return serial(async () => {
    if (isNative()) await writeNativeOwner(null)
    else writeLocalOwner(null)
    await clearOfflineStore()
    onCleared?.()
  })
}

// A different user than the one the store holds: it is emptied first.
export function claimOfflineCache(userId: number, onCleared?: () => void): Promise<void> {
  return serial(async () => {
    const owner = isNative() ? await readNativeOwner() : readLocalOwner()
    if (owner !== null && owner !== String(userId)) {
      await clearOfflineStore()
      onCleared?.()
    }
    if (isNative()) await writeNativeOwner(String(userId))
    else writeLocalOwner(String(userId))
  })
}

export function imageHashes(recipe: Recipe): string[] {
  const all = recipe.mainImage ? [recipe.mainImage, ...recipe.images] : recipe.images
  return all.map((image) => image.hash)
}

async function imageBytes(hash: string): Promise<number> {
  const size = await offlineImageSize(hash)
  if (size !== undefined) return size
  // Images stored before #364 have no size entry until the usage display backfills it; only those are read.
  const image = await offlineGet<CachedImage>('images', hash)
  return image ? image.data.byteLength : 0
}

async function measure(recipe: Recipe): Promise<number> {
  const sizes = await Promise.all(imageHashes(recipe).map(imageBytes))
  return sizes.reduce((n, size) => n + size, sizeOf(recipe))
}

// `opened` marks a real visit (LRU order); a sync or a write only refreshes the copy. `onlyIfCached` updates an
// existing entry without adding one (writes to recipes that were never opened offline-on). `filled`: added by the
// sync to fill free places (#556); a new entry gets lastOpened 0, so it goes before every opened one. Resolves to the
// entry's bytes (0 when nothing was written). `unless`: asked in the same step about the copy to be replaced, so a
// change made while the answer was on its way isn't overwritten (#625).
export function cacheRecipe(
  userId: number,
  recipe: Recipe,
  {
    opened = false,
    pinned,
    onlyIfCached = false,
    filled = false,
    unless,
  }: {
    opened?: boolean
    pinned?: boolean
    onlyIfCached?: boolean
    filled?: boolean
    unless?: (current: Recipe) => boolean
  } = {},
): Promise<number> {
  return serial(async () => {
    const key = recipeKey(userId, recipe.id)
    const existing = await offlineGet<CachedRecipe>('recipes', key)
    if (!existing && onlyIfCached) return 0
    if (existing && unless?.(existing.recipe)) return 0
    const entry: CachedRecipe = {
      userId,
      recipe,
      lastOpened: opened ? stamp() : existing ? existing.lastOpened : filled ? 0 : stamp(),
      pinned: pinned ?? existing?.pinned ?? false,
      bytes: await measure(recipe),
    }
    await offlinePut('recipes', key, entry)
    return entry.bytes
  })
}

// Changes part of a copy, in one step so nothing written meanwhile is lost. What comes out is not the server's content
// as a whole any more, so the version goes and the next sync loads the recipe (#625).
export function patchCachedRecipe(
  userId: number,
  id: RecipeId,
  change: Partial<Recipe>,
  unless?: (current: Recipe) => boolean,
): Promise<void> {
  return serial(async () => {
    const key = recipeKey(userId, id)
    const existing = await offlineGet<CachedRecipe>('recipes', key)
    if (!existing || unless?.(existing.recipe)) return
    const { syncVersion: _, ...content } = existing.recipe
    const recipe: Recipe = { ...content, ...change }
    // `bytes` stays: the reload that follows measures again.
    await offlinePut('recipes', key, { ...existing, recipe })
  })
}

// An existing copy keeps its content: the page that pins may show an older state (an offline rating, a sync since).
export async function pinCachedRecipe(userId: number, recipe: Recipe, pinned: boolean): Promise<void> {
  const kept = await serial(async () => {
    const key = recipeKey(userId, recipe.id)
    const existing = await offlineGet<CachedRecipe>('recipes', key)
    if (existing) await offlinePut('recipes', key, { ...existing, pinned })
    return existing !== undefined
  })
  if (!kept) await cacheRecipe(userId, recipe, { pinned })
}

// The recipe is unchanged but its images may have arrived or gone: only `bytes` follows, never the content, which may
// have changed since the caller read it.
export function remeasureCachedRecipe(userId: number, id: RecipeId): Promise<void> {
  return serial(async () => {
    const key = recipeKey(userId, id)
    const existing = await offlineGet<CachedRecipe>('recipes', key)
    if (!existing) return
    const bytes = await measure(existing.recipe)
    if (bytes !== existing.bytes) await offlinePut('recipes', key, { ...existing, bytes })
  })
}

export async function readCachedRecipe(userId: number, id: RecipeId): Promise<Recipe | undefined> {
  return (await offlineGet<CachedRecipe>('recipes', recipeKey(userId, id)))?.recipe
}

export async function listCachedRecipes(userId: number): Promise<Recipe[]> {
  const entries = await offlineEntries<CachedRecipe>('recipes')
  return entries.filter((e) => e.value.userId === userId).map((e) => e.value.recipe)
}

// What the sync's fill needs: the user's cached ids, the unpinned ones among them (they count against `maxRecipes`),
// and the bytes the store holds on this device (the limit is per device).
export async function offlineRecipeStats(
  userId: number,
): Promise<{ ids: Set<RecipeId>; unpinned: RecipeId[]; totalBytes: number }> {
  const entries = (await offlineEntries<CachedRecipe>('recipes')).map((e) => e.value)
  const mine = entries.filter((e) => e.userId === userId)
  return {
    ids: new Set(mine.map((e) => e.recipe.id)),
    unpinned: mine.filter((e) => !e.pinned).map((e) => e.recipe.id),
    totalBytes: entries.reduce((n, e) => n + e.bytes, 0),
  }
}

export function removeCachedRecipe(userId: number, id: RecipeId, unless?: (current: Recipe) => boolean): Promise<void> {
  return serial(async () => {
    if (unless) {
      const existing = await offlineGet<CachedRecipe>('recipes', recipeKey(userId, id))
      if (!existing || unless(existing.recipe)) return
    }
    await removeCachedRecipeInStep(userId, id)
  })
}

// For a caller already inside a serial step (queue.ts), so the check and the removal can't be split by another write.
export function removeCachedRecipeInStep(userId: number, id: RecipeId): Promise<void> {
  return offlineDelete('recipes', recipeKey(userId, id))
}

// After the upload of an offline-created recipe: the temp entry moves to the server id, keeping its LRU place.
// `keepLocal`: edits made while the create was on the wire are still waiting, so the local copy stays newer.
export function renameCachedRecipe(
  userId: number,
  tempId: RecipeId,
  created: Recipe,
  keepLocal = false,
): Promise<void> {
  return serial(async () => {
    const existing = await offlineGet<CachedRecipe>('recipes', recipeKey(userId, tempId))
    await offlineDelete('recipes', recipeKey(userId, tempId))
    // The local content stays, but its base is now the server's stamp (#558).
    const recipe =
      keepLocal && existing ? { ...existing.recipe, id: created.id, updatedAt: created.updatedAt } : created
    const entry: CachedRecipe = {
      userId,
      recipe,
      lastOpened: existing?.lastOpened ?? stamp(),
      pinned: existing?.pinned ?? false,
      bytes: await measure(recipe),
    }
    await offlinePut('recipes', recipeKey(userId, recipe.id), entry)
  })
}

// An upload went through while later edits still wait: the local content stays, the stamp becomes the server's, so
// an editor opened from this copy sends the right baseUpdatedAt (#558).
export function setCachedStamp(userId: number, id: RecipeId, updatedAt: string | null): Promise<void> {
  return serial(async () => {
    const key = recipeKey(userId, id)
    const existing = await offlineGet<CachedRecipe>('recipes', key)
    if (existing) await offlinePut('recipes', key, { ...existing, recipe: { ...existing.recipe, updatedAt } })
  })
}

export async function isRecipePinned(userId: number, id: RecipeId): Promise<boolean> {
  return (await offlineGet<CachedRecipe>('recipes', recipeKey(userId, id)))?.pinned ?? false
}

// The ETag always belongs to exactly the stored data (#626): both are written in one transaction, and data that isn't a
// server answer as it came (a local change) is written without one, which drops the old tag.
export function writeCatalog(userId: number, name: string, value: unknown, etag?: string | null): Promise<void> {
  return offlinePutAll('meta', {
    [catalogKey(userId, name)]: value,
    [catalogTagKey(userId, name)]: etag ?? undefined,
  })
}

export async function readCatalogTag(userId: number, name: string): Promise<string | undefined> {
  const [etag, value] = await Promise.all([
    offlineGet<string>('meta', catalogTagKey(userId, name)),
    readCatalog(userId, name),
  ])
  if (etag === undefined || value !== undefined) return etag
  await dropCatalogTag(userId, name)
  return undefined
}

export function dropCatalogTag(userId: number, name: string): Promise<void> {
  return offlineDelete('meta', catalogTagKey(userId, name))
}

export function readCatalog<T>(userId: number, name: string): Promise<T | undefined> {
  return offlineGet<T>('meta', catalogKey(userId, name))
}

export function cacheImage(hash: string, image: CachedImage): Promise<void> {
  return offlinePutImage(hash, image)
}

export function readCachedImage(hash: string): Promise<CachedImage | undefined> {
  return offlineGet<CachedImage>('images', hash)
}

// „Belegter Speicher“ as „Rezepte“, „Bilder“ (#640) and „Einkaufslisten“ (#827). Per device, like the limit: the store holds one user at a time.
export function storageBreakdown(): Promise<OfflineUsage> {
  return offlineUsage()
}

// „Nur Bilder löschen“ (#640): on the write chain, so no recipe write measures against images that are about to go.
// Every entry's `bytes` is measured again (now without images), so the limit counts what is really left.
export function clearCachedImages(): Promise<void> {
  return serial(async () => {
    await clearOfflineImages()
    const entries = await offlineEntries<CachedRecipe>('recipes')
    await Promise.all(
      entries.map(({ key, value }) => offlinePut('recipes', key, { ...value, bytes: sizeOf(value.recipe) })),
    )
  })
}

type EvictionCandidate = { key: string; pinned: boolean; lastOpened: number; bytes: number }

// Unpinned beyond `maxUnpinned` (null: no count limit) go first, then, while the total is over the limit, the least
// recently opened unpinned ones. Pins are never evicted, even when they alone exceed the limit.
export function pickEvictions(
  entries: EvictionCandidate[],
  limitBytes: number,
  maxUnpinned: number | null = null,
): string[] {
  const unpinned = entries.filter((e) => !e.pinned).sort((a, b) => a.lastOpened - b.lastOpened)
  const evicted: string[] = []
  let total = entries.reduce((n, e) => n + e.bytes, 0)
  for (const entry of unpinned) {
    if ((maxUnpinned === null || unpinned.length - evicted.length <= maxUnpinned) && total <= limitBytes) break
    evicted.push(entry.key)
    total -= entry.bytes
  }
  return evicted
}

// Recipes with changes waiting for upload count as pinned: evicting them would lose the local state.
async function keysWithPendingOps(): Promise<Set<string>> {
  const queues = await offlineEntries<QueuedOp[]>('queue')
  const keys = new Set<string>()
  for (const { key, value } of queues)
    for (const op of value)
      if (op.kind !== 'categoryRecipe' && op.kind !== 'categoryRecipes' && op.kind !== 'shoppingCheck')
        keys.add(recipeKey(Number(key), op.kind === 'create' ? op.tempId : op.id))
  return keys
}

// Per device, across users: the limit is about this device's storage. Images no remaining recipe uses go too.
// The count comes from the settings at call time, so a changed „Rezepte offline“ applies on the next write or sync.
export function enforceOfflineLimits(
  limitBytes: number,
  maxUnpinned: number | null = loadOfflineSettings().maxRecipes,
): Promise<void> {
  return serial(async () => {
    const entries = await offlineEntries<CachedRecipe>('recipes')
    const pending = await keysWithPendingOps()
    const evicted = new Set(
      pickEvictions(
        entries.map((e) => ({
          key: e.key,
          pinned: e.value.pinned || pending.has(e.key),
          lastOpened: e.value.lastOpened,
          bytes: e.value.bytes,
        })),
        limitBytes,
        maxUnpinned,
      ),
    )
    await Promise.all([...evicted].map((key) => offlineDelete('recipes', key)))
    const used = new Set(entries.filter((e) => !evicted.has(e.key)).flatMap((e) => imageHashes(e.value.recipe)))
    const images = await offlineKeys('images')
    await Promise.all(images.filter((hash) => !used.has(hash)).map((hash) => offlineDeleteImage(hash)))
  })
}
