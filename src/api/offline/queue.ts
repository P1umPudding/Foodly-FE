// Offline changes waiting for upload (O3), one ordered list per user in the `queue` store. Writes made without
// network land here and take effect locally at once; the upload replays them in order. PUT is a full replace, so
// consecutive edits of one recipe collapse into one op. A recipe created offline gets a negative temp id until the
// server assigns the real one, which an alias map then resolves everywhere.
import { categoryRecipeErrorText } from '../categoryErrors'
import { isBareHttpStatus, NetworkError, userErrorText } from '../http'
import type {
  CreateRecipe,
  Ingredient,
  Recipe,
  RecipeId,
  ShoppingItemId,
  ShoppingListId,
  TagId,
  UserCategory,
  UserCategoryId,
} from '../protocol'
import {
  renameCachedRecipe,
  cacheRecipe,
  readCachedRecipe,
  readCatalog,
  removeCachedRecipeInStep,
  serial,
  setCachedStamp,
} from './cache'
import { describeOp, errorStatus, isConflictError, isGoneError, isStaleError, STALE_RECIPE_TEXT } from './conflicts'
import type { Conflict } from './conflicts'
import { offlineGet, offlinePut, offlineUpdate } from './db'
import { markReachable } from './status'

export type QueuedOp =
  | { seq: number; kind: 'create'; tempId: RecipeId; input: CreateRecipe }
  // `base`: the recipe's updatedAt the edit builds on, sent as baseUpdatedAt (#558). A merge keeps the oldest.
  | { seq: number; kind: 'update'; id: RecipeId; input: CreateRecipe; base?: string }
  // The name is kept for a conflict entry: the cached copy is gone by the time the delete is rejected.
  | { seq: number; kind: 'delete'; id: RecipeId; name?: string }
  // One recipe into a category or out of it (#885). The name is for a conflict entry: a category no longer shared is gone.
  | {
      seq: number
      kind: 'categoryRecipe'
      categoryId: UserCategoryId
      recipeId: RecipeId
      add: boolean
      categoryName: string
    }
  // A category's whole list. Not written any more, but a queue from before #885 can still hold one.
  | { seq: number; kind: 'categoryRecipes'; categoryId: UserCategoryId; recipeIds: RecipeId[] }
  | { seq: number; kind: 'rating'; id: RecipeId; rating: number | null }
  // A tick on a shopping list (#827). The name is for a conflict entry, `uid` tells it from another tab's (`store`).
  | {
      seq: number
      kind: 'shoppingCheck'
      listId: ShoppingListId
      itemId: ShoppingItemId
      checked: boolean
      name: string
      uid?: string
    }

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
export type NewOp = DistributiveOmit<QueuedOp, 'seq'>

type CategoryOp = Extract<QueuedOp, { kind: 'categoryRecipe' | 'categoryRecipes' }>
const isCategoryOp = <T extends NewOp>(op: T): op is Extract<T, { kind: CategoryOp['kind'] }> =>
  op.kind === 'categoryRecipe' || op.kind === 'categoryRecipes'

export const isTempId = (id: RecipeId) => id < 0

function recipeOf(op: NewOp): RecipeId | null {
  if (op.kind === 'create') return op.tempId
  if (isCategoryOp(op) || op.kind === 'shoppingCheck') return null
  return op.id
}

// `inFlight` is the op being sent right now: nothing merges into it or removes it, or the edit would be lost with
// the request already on the wire. A later op then simply follows it.
export function enqueueOp(ops: QueuedOp[], op: NewOp, inFlight: number | null = null): QueuedOp[] {
  const seq = ops.reduce((max, o) => Math.max(max, o.seq), 0) + 1
  const idle = (o: QueuedOp) => o.seq !== inFlight
  const append = (list: QueuedOp[]) => [...list, { ...op, seq } as QueuedOp]

  if (op.kind === 'update') {
    const create = ops.find((o) => o.kind === 'create' && o.tempId === op.id && idle(o))
    if (create)
      return ops.map((o) => (o === create && o.kind === 'create' ? { ...o, input: mergedInput(o.input, op.input) } : o))
    const update = ops.find((o) => o.kind === 'update' && o.id === op.id && idle(o))
    if (update)
      return ops.map((o) => (o === update && o.kind === 'update' ? { ...o, input: mergedInput(o.input, op.input) } : o))
    return append(ops)
  }
  if (op.kind === 'rating') {
    const rating = ops.find((o) => o.kind === 'rating' && o.id === op.id && idle(o))
    if (rating) return ops.map((o) => (o === rating ? { ...o, rating: op.rating } : o))
    return append(ops)
  }
  if (op.kind === 'shoppingCheck') {
    // All idle ones: after a failed upload the one that was in flight and the one that followed it both wait.
    return append(ops.filter((o) => !(o.kind === 'shoppingCheck' && o.itemId === op.itemId && idle(o))))
  }
  if (op.kind === 'categoryRecipe') {
    // The last word counts: adding what is in and removing what isn't change nothing on the server.
    const sameRecipe = (o: QueuedOp) =>
      o.kind === 'categoryRecipe' && o.categoryId === op.categoryId && o.recipeId === op.recipeId
    return append(ops.filter((o) => !(sameRecipe(o) && idle(o))))
  }
  if (op.kind === 'categoryRecipes') {
    // Appended, never replaced in place: an earlier position could put it ahead of a create it references.
    return append(ops.filter((o) => !(o.kind === 'categoryRecipes' && o.categoryId === op.categoryId && idle(o))))
  }
  if (op.kind === 'delete') {
    const ofRecipe = (o: QueuedOp) => (o.kind === 'categoryRecipe' ? o.recipeId : recipeOf(o)) === op.id && idle(o)
    const create = ops.find((o) => o.kind === 'create' && o.tempId === op.id && idle(o))
    if (create) {
      // Never reached the server: drop every trace, no request at all.
      return ops
        .filter((o) => !ofRecipe(o))
        .map((o) => (o.kind === 'categoryRecipes' ? { ...o, recipeIds: o.recipeIds.filter((id) => id !== op.id) } : o))
    }
    return append(ops.filter((o) => !ofRecipe(o)))
  }
  return append(ops)
}

// A later save replaces the earlier one, except for a `nutrition` it leaves out: absent means "keep" on the server, so
// the import's values sent with the create must survive an autosave merged into it.
function mergedInput(earlier: CreateRecipe, later: CreateRecipe): CreateRecipe {
  return later.nutrition === undefined && earlier.nutrition !== undefined
    ? { ...later, nutrition: earlier.nutrition }
    : later
}

// A queue from before #971 can still hold a recipe's free-text `time`, which is not sent any more.
function withoutOldFields(op: QueuedOp): QueuedOp {
  if (op.kind !== 'create' && op.kind !== 'update') return op
  const { time: _time, ...input } = op.input as CreateRecipe & { time?: unknown }
  return { ...op, input }
}

function rewriteTempId(ops: QueuedOp[], tempId: RecipeId, realId: RecipeId): QueuedOp[] {
  const swap = (id: RecipeId) => (id === tempId ? realId : id)
  return ops.map((o) => {
    if (o.kind === 'categoryRecipes') return { ...o, recipeIds: o.recipeIds.map(swap) }
    if (o.kind === 'categoryRecipe') return { ...o, recipeId: swap(o.recipeId) }
    if (o.kind === 'create' || o.kind === 'shoppingCheck') return o
    return { ...o, id: swap(o.id) }
  })
}

// --- State: persisted queue, in-memory mirror for synchronous reads ---------------------------------------------

const queueKey = (userId: number) => String(userId)
const tempIdKey = (userId: number) => `${userId}:tempId`
const aliasKey = (userId: number) => `${userId}:aliases`
const conflictsKey = (userId: number) => `${userId}:conflicts`

export type QueueState = { pending: number; failed: string | null }
export type QueueEvent =
  | { type: 'idChanged'; tempId: RecipeId; realId: RecipeId }
  | { type: 'uploaded'; kinds: QueuedOp['kind'][] }
  | { type: 'conflict'; conflict: Conflict; kind: QueuedOp['kind'] }

let loadedFor: number | null = null
let loading: { userId: number; done: Promise<void> } | null = null
// Bumped by every reset: a load or an upload step that started before it must not bring cleared data back.
let generation = 0
let ops: QueuedOp[] = []
let aliases = new Map<RecipeId, RecipeId>()
let state: QueueState = { pending: 0, failed: null }
// Ticks and the other changes upload side by side (`uploadRunner`), each with its own op on the wire.
type Lane = 'ticks' | 'changes'
const laneOf = (op: { kind: QueuedOp['kind'] }): Lane => (op.kind === 'shoppingCheck' ? 'ticks' : 'changes')
const inFlight: Record<Lane, number | null> = { ticks: null, changes: null }
const failures: Record<Lane, string | null> = { ticks: null, changes: null }
function setFailed(lane: Lane, failed: string | null) {
  failures[lane] = failed
  setState({ failed: failures.changes ?? failures.ticks })
}
function clearFailures() {
  failures.ticks = null
  failures.changes = null
}
// Our own saves, per recipe: the base a save was sent with (none = '') -> the updatedAt it got back. An editor still
// holding the old stamp would otherwise run into its own earlier save. Memory only: a reopened editor reads the cache,
// which always has the newest stamp.
const ownStamps = new Map<string, string>()
// Replaced, never mutated: the array itself is the useSyncExternalStore snapshot.
let conflicts: Conflict[] = []
const conflictListeners = new Set<() => void>()
const stateListeners = new Set<() => void>()
const eventListeners = new Set<(event: QueueEvent) => void>()
const tempIdListeners = new Set<(userId: number, tempId: RecipeId, realId: RecipeId) => void>()

// The waiting ticks by item, replaced only when they change: a useSyncExternalStore snapshot like the conflicts.
let ticks: ReadonlyMap<ShoppingItemId, boolean> = new Map()
const tickListeners = new Set<() => void>()
function setOps(next: QueuedOp[]) {
  ops = next
  const waiting = new Map(next.flatMap((o) => (o.kind === 'shoppingCheck' ? [[o.itemId, o.checked] as const] : [])))
  if (waiting.size === ticks.size && [...waiting].every(([id, checked]) => ticks.get(id) === checked)) return
  ticks = waiting
  tickListeners.forEach((fn) => fn())
}
export const queuedTicks = () => ticks
export function subscribeTicks(fn: () => void): () => void {
  tickListeners.add(fn)
  return () => tickListeners.delete(fn)
}

function setState(next: Partial<QueueState>) {
  const merged = { ...state, ...next }
  if (merged.pending === state.pending && merged.failed === state.failed) return
  state = merged
  stateListeners.forEach((fn) => fn())
}
const emit = (event: QueueEvent) => eventListeners.forEach((fn) => fn(event))
function setConflicts(next: Conflict[]) {
  if (next === conflicts) return
  conflicts = next
  conflictListeners.forEach((fn) => fn())
}

export const queueState = (): QueueState => state
export function subscribeQueue(fn: () => void): () => void {
  stateListeners.add(fn)
  return () => stateListeners.delete(fn)
}
export const queueConflicts = (): Conflict[] => conflicts
export function subscribeConflicts(fn: () => void): () => void {
  conflictListeners.add(fn)
  return () => conflictListeners.delete(fn)
}
export function onQueueEvent(fn: (event: QueueEvent) => void): () => void {
  eventListeners.add(fn)
  return () => eventListeners.delete(fn)
}

// Called inside the upload step, right as the alias appears (unlike `idChanged`, which follows after awaits): a
// listener moving data from the temp id to the real one runs before anything can already write under the real id.
export function onTempIdResolved(fn: (userId: number, tempId: RecipeId, realId: RecipeId) => void): () => void {
  tempIdListeners.add(fn)
  return () => tempIdListeners.delete(fn)
}

// Null when the mirror is already loaded, so callers can stay synchronous on the common path.
export function ensureQueueLoaded(userId: number): Promise<void> | null {
  if (loadedFor === userId) return null
  if (loading?.userId === userId) return loading.done
  const startedIn = generation
  const done = (async () => {
    const [stored, storedAliases, storedConflicts] = await Promise.all([
      offlineGet<QueuedOp[]>('queue', queueKey(userId)),
      offlineGet<Record<string, RecipeId>>('meta', aliasKey(userId)),
      offlineGet<Conflict[]>('meta', conflictsKey(userId)),
    ])
    if (startedIn !== generation) return
    // Another tab may have added a tick under a number already taken here.
    setOps((stored ?? []).map((op, i) => ({ ...withoutOldFields(op), seq: i + 1 })))
    setConflicts(storedConflicts ?? [])
    aliases = new Map(Object.entries(storedAliases ?? {}).map(([temp, real]) => [Number(temp), real]))
    loadedFor = userId
    clearFailures()
    setState({ pending: ops.length, failed: null })
  })().finally(() => {
    if (loading?.done === done) loading = null
  })
  loading = { userId, done }
  return done
}

// Sign-out, user switch or „Cache leeren“ emptied the store.
export function resetQueueState(): void {
  generation++
  loading = null
  loadedFor = null
  setOps([])
  aliases = new Map()
  inFlight.ticks = null
  inFlight.changes = null
  clearFailures()
  ownStamps.clear()
  setState({ pending: 0, failed: null })
  setConflicts([])
}

const stampKey = (id: RecipeId, base: string | undefined) => `${id}|${base ?? ''}`

export function rememberStamp(id: RecipeId, base: string | undefined, updatedAt: string | null): void {
  if (updatedAt !== null && updatedAt !== base) ownStamps.set(stampKey(id, base), updatedAt)
}

// The base to send for an edit built on `base`: the stamp of our own last save that followed it, if any.
export function latestBase(id: RecipeId, base: string | undefined): string | undefined {
  let current = base
  // Bounded: a server clock stepping back could hand out an earlier stamp again and close a cycle.
  for (let hops = 0; hops < 100; hops++) {
    const next = ownStamps.get(stampKey(id, current))
    if (next === undefined) break
    current = next
  }
  return current
}

export const resolveRecipeId = (id: RecipeId): RecipeId => aliases.get(id) ?? id
export function tempIdFor(realId: RecipeId): RecipeId | null {
  for (const [temp, real] of aliases) if (real === realId) return temp
  return null
}

export function hasPendingOps(recipeIds: RecipeId[], categoryId?: UserCategoryId): boolean {
  return ops.some((o) => {
    if (o.kind === 'categoryRecipes') return o.categoryId === categoryId
    if (o.kind === 'categoryRecipe') return o.categoryId === categoryId && recipeIds.includes(o.recipeId)
    return recipeIds.includes(recipeOf(o) as RecipeId)
  })
}

// The categories as the waiting changes leave them; the server's answer doesn't know them yet.
export function withQueuedCategoryOps(list: UserCategory[]): UserCategory[] {
  return ops.filter(isCategoryOp).reduce((l, op) => applyCategoryOp(l, op), list)
}

export function applyCategoryOp(list: UserCategory[], op: DistributiveOmit<CategoryOp, 'seq'>): UserCategory[] {
  return list.map((c) => {
    if (c.id !== op.categoryId) return c
    if (op.kind === 'categoryRecipes') {
      // The server keeps what others added.
      const others = c.recipes.filter((id) => c.myRecipes && !c.myRecipes.includes(id) && !op.recipeIds.includes(id))
      return { ...c, recipes: [...op.recipeIds, ...others] }
    }
    const { recipeId } = op
    if (op.add)
      return c.recipes.includes(recipeId)
        ? c
        : { ...c, recipes: [...c.recipes, recipeId], myRecipes: c.myRecipes && [...c.myRecipes, recipeId] }
    const without = (ids: RecipeId[]) => ids.filter((id) => id !== recipeId)
    return {
      ...c,
      recipes: without(c.recipes),
      myRecipes: c.myRecipes && without(c.myRecipes),
      privateRecipes: c.privateRecipes && without(c.privateRecipes),
    }
  })
}

export const isWaitingForCategory = (recipe: RecipeId): boolean =>
  ops.some((o) => o.kind === 'categoryRecipe' && o.recipeId === recipe)

export const hasPendingCategoryOps = () => ops.some(isCategoryOp)

export function queuedTagNames(): Set<TagId> {
  return new Set(ops.flatMap((o) => (o.kind === 'create' || o.kind === 'update' ? o.input.tags : [])))
}

export function pendingRecipeIds(): Set<RecipeId> {
  return new Set(ops.map(recipeOf).filter((id): id is RecipeId => id !== null))
}

// A second tab writes the same entry from its own copy, so ticks this tab doesn't know stay (#827). Its other changes
// are not merged: a waiting create would be uploaded twice.
// `ticked`: the item ticked just now, whose older ticks go in any case.
async function store(userId: number, next: QueuedOp[], ticked?: ShoppingItemId) {
  const uids = (list: QueuedOp[]) => list.flatMap((o) => (o.kind === 'shoppingCheck' ? [o.uid] : []))
  const own = new Set([...uids(ops), ...uids(next)])
  await offlineUpdate<QueuedOp[]>('queue', queueKey(userId), (stored = []) => [
    ...next,
    ...stored.filter((o) => o.kind === 'shoppingCheck' && !own.has(o.uid) && o.itemId !== ticked),
  ])
  setOps(next)
  setState({ pending: next.length })
}

// Ids go through the alias map inside the write step: a create that finished uploading between the caller's
// resolve and this step would otherwise leave a temp id behind, which the server rejects and which stops the queue.
// Resolves the recipe id the op was queued under.
// An update's base goes through our own stamps here too, for an upload that finished in the same window.
function withAliases(op: NewOp): NewOp {
  if (op.kind === 'create' || op.kind === 'shoppingCheck') return op
  if (op.kind === 'categoryRecipes') return { ...op, recipeIds: op.recipeIds.map(resolveRecipeId) }
  if (op.kind === 'categoryRecipe') return { ...op, recipeId: resolveRecipeId(op.recipeId) }
  const id = resolveRecipeId(op.id)
  if (op.kind !== 'update') return { ...op, id }
  const base = latestBase(id, op.base)
  return base === undefined ? { ...op, id } : { ...op, id, base }
}

// `signal`: a write whose caller dropped it meanwhile (the editor after a conflict, #427). Checked inside the serial
// step, the last point before the queue changes, so it also catches a write that waited behind the rejection.
export async function enqueue(userId: number, op: NewOp, signal?: AbortSignal): Promise<RecipeId | null> {
  await ensureQueueLoaded(userId)
  return serial(async () => {
    signal?.throwIfAborted()
    let resolved = withAliases(op)
    const recipeId = recipeOf(resolved)
    // A temp id without its create: the server rejected the create, so every further write would be rejected too
    // (the editor and the category lists may still hold the temp id).
    const orphan = (id: RecipeId) => isTempId(id) && !ops.some((o) => o.kind === 'create' && o.tempId === id)
    const target = resolved.kind === 'categoryRecipe' ? resolved.recipeId : recipeId
    if (target !== null && op.kind !== 'create' && orphan(target)) throw new Error('Rezept wurde nicht übernommen')
    if (resolved.kind === 'categoryRecipes')
      resolved = { ...resolved, recipeIds: resolved.recipeIds.filter((id) => !orphan(id)) }
    if (resolved.kind === 'shoppingCheck') resolved = { ...resolved, uid: `${Date.now()}-${Math.random()}` }
    const ticked = resolved.kind === 'shoppingCheck' ? resolved.itemId : undefined
    await store(userId, enqueueOp(ops, resolved, inFlight[laneOf(resolved)]), ticked)
    return recipeOf(resolved)
  })
}

export function nextTempId(userId: number): Promise<RecipeId> {
  return serial(async () => {
    const next = ((await offlineGet<number>('meta', tempIdKey(userId))) ?? 0) - 1
    await offlinePut('meta', tempIdKey(userId), next)
    return next
  })
}

// --- Upload ---------------------------------------------------------------------------------------------------

export type UploadDeps = {
  createRecipe: (input: CreateRecipe) => Promise<Recipe>
  updateRecipe: (id: RecipeId, input: CreateRecipe, baseUpdatedAt?: string) => Promise<Recipe>
  deleteRecipe: (id: RecipeId) => Promise<void>
  setCategoryRecipes: (id: UserCategoryId, recipeIds: RecipeId[]) => Promise<unknown>
  addToCategory: (id: UserCategoryId, recipeId: RecipeId) => Promise<unknown>
  removeFromCategory: (id: UserCategoryId, recipeId: RecipeId) => Promise<unknown>
  checkItem?: (listId: ShoppingListId, itemId: ShoppingItemId, checked: boolean) => Promise<unknown>
  setRating?: (id: RecipeId, rating: number | null) => Promise<unknown>
  // Rejected for good, so the op becomes a conflict entry and the upload moves on. Default: an ApiError 4xx.
  isConflict?: (e: unknown) => boolean
  // A delete whose recipe is already gone did what it should; a tick on a deleted item or list has nothing left to do,
  // nor has a removal from a category that is gone.
  isGone?: (e: unknown) => boolean
  // The HTTP status kept with a conflict entry. Default: an ApiError's status.
  statusOf?: (e: unknown) => number | undefined
}

function send(op: QueuedOp, deps: UploadDeps): Promise<unknown> {
  switch (op.kind) {
    case 'create':
      return deps.createRecipe(op.input)
    case 'update':
      return deps.updateRecipe(op.id, op.input, op.base)
    case 'delete':
      return deps.deleteRecipe(op.id)
    case 'categoryRecipes':
      return deps.setCategoryRecipes(op.categoryId, op.recipeIds)
    case 'categoryRecipe':
      return op.add
        ? deps.addToCategory(op.categoryId, op.recipeId)
        : deps.removeFromCategory(op.categoryId, op.recipeId)
    case 'shoppingCheck':
      return deps.checkItem ? deps.checkItem(op.listId, op.itemId, op.checked) : Promise.resolve()
    case 'rating':
      return deps.setRating ? deps.setRating(op.id, op.rating) : Promise.resolve()
  }
}

const isDoneWhenGone = (op: QueuedOp) =>
  op.kind === 'delete' || op.kind === 'shoppingCheck' || (op.kind === 'categoryRecipe' && !op.add)

// Ticks upload on any connection, the rest only where „Hochladen“ allows it (#827).
export type UploadScope = 'all' | 'ticks'

// Strictly in order within a lane. A rejection (4xx, see isConflictError) turns the op into a conflict entry and the run goes on.
// Any other failure stops the run and keeps that op and all after it: a network error counts as still waiting,
// anything else (5xx, an expired session) is shown as failed until a later run gets through.
// Resolves whether anything was uploaded. A call during a run asks for one more pass instead of being dropped.
function uploadRunner(lane: Lane): (userId: number, deps: UploadDeps) => Promise<boolean> {
  let flushing: Promise<boolean> | null = null
  let dirty = false

  const run = async (userId: number, deps: UploadDeps): Promise<boolean> => {
    await ensureQueueLoaded(userId)
    const startedIn = generation
    const sent: QueuedOp['kind'][] = []
    do {
      dirty = false
      for (;;) {
        const head = await serial(async () => {
          if (startedIn !== generation) return undefined
          const op = ops.find((o) => laneOf(o) === lane)
          inFlight[lane] = op?.seq ?? null
          return op
        })
        if (!head) break
        let result: unknown
        try {
          result = await send(head, deps)
        } catch (e) {
          if (!(e instanceof NetworkError)) {
            if (isDoneWhenGone(head) && (deps.isGone ?? isGoneError)(e)) {
              markReachable(true)
              sent.push(head.kind)
              await uploaded(userId, head, undefined, startedIn)
              continue
            }
            if ((deps.isConflict ?? isConflictError)(e)) {
              markReachable(true)
              await rejected(userId, head, e, startedIn, (deps.statusOf ?? errorStatus)(e))
              continue
            }
          }
          const network = e instanceof NetworkError
          markReachable(!network)
          if (startedIn === generation) {
            inFlight[lane] = null
            // Shown after "Hochladen fehlgeschlagen:", so a bare status gets a short word, not the full server sentence.
            if (!network) setFailed(lane, isBareHttpStatus(e) ? 'Serverfehler' : (userErrorText(e) ?? String(e)))
          }
          if (sent.length) emit({ type: 'uploaded', kinds: sent })
          return sent.length > 0
        }
        markReachable(true)
        sent.push(head.kind)
        await uploaded(userId, head, result, startedIn)
      }
    } while (dirty)
    if (startedIn === generation) setFailed(lane, null)
    if (sent.length) emit({ type: 'uploaded', kinds: sent })
    return sent.length > 0
  }

  return (userId, deps) => {
    if (flushing) {
      dirty = true
      return flushing
    }
    flushing = run(userId, deps).finally(() => {
      flushing = null
    })
    return flushing
  }
}

// Side by side: ticks depend on nothing, and a slow or stuck recipe change must not hold them up in the shop.
const flushTicks = uploadRunner('ticks')
const flushChanges = uploadRunner('changes')

export async function flushQueue(userId: number, deps: UploadDeps, scope: UploadScope = 'all'): Promise<boolean> {
  const ticks = flushTicks(userId, deps)
  if (scope === 'ticks') return ticks
  return (await Promise.all([ticks, flushChanges(userId, deps)])).some(Boolean)
}

async function uploaded(userId: number, op: QueuedOp, result: unknown, startedIn: number) {
  const tempId = op.kind === 'create' ? op.tempId : null
  const created = tempId !== null ? (result as Recipe) : null
  const saved = op.kind === 'create' || op.kind === 'update' ? (result as Recipe | undefined) : undefined
  const current = await serial(async () => {
    // Cleared (sign-out, „Cache leeren“) while the request was out: nothing to write back.
    if (startedIn !== generation) return false
    let next = ops.filter((o) => o.seq !== op.seq)
    if (created && tempId !== null) {
      next = rewriteTempId(next, tempId, created.id)
      aliases.set(tempId, created.id)
      // No await before this. Should the alias write below fail, the moved data already waits under the real id.
      tempIdListeners.forEach((fn) => {
        try {
          fn(userId, tempId, created.id)
        } catch {
          // Best effort: stub data must never stop the upload.
        }
      })
      await offlinePut('meta', aliasKey(userId), Object.fromEntries(aliases))
    }
    if (saved?.updatedAt) {
      // Every later edit of this recipe builds on the local state, which already holds this one.
      const stamp = saved.updatedAt
      next = next.map((o) => (o.kind === 'update' && o.id === saved.id ? { ...o, base: stamp } : o))
      // A create's "no base" maps too (an editor still on the temp id has none); a base-less update stays base-less.
      if (op.kind === 'create' || (op.kind === 'update' && op.base !== undefined))
        rememberStamp(saved.id, op.kind === 'update' ? op.base : undefined, stamp)
    }
    inFlight[laneOf(op)] = null
    await store(userId, next)
    return true
  })
  if (!current) return
  if (created && tempId !== null) {
    await renameCachedRecipe(userId, tempId, created, hasPendingOps([created.id])).catch(() => {})
    emit({ type: 'idChanged', tempId, realId: created.id })
  } else if (op.kind === 'update') {
    // The server's answer is the truth unless newer local edits are already waiting; its stamp is in any case.
    if (!hasPendingOps([op.id])) await cacheRecipe(userId, result as Recipe, { onlyIfCached: true }).catch(() => {})
    else if (saved) await setCachedStamp(userId, op.id, saved.updatedAt).catch(() => {})
  }
}

// A rejection is final, so the server text's "try again later" would mislead.
function conflictMessage(op: QueuedOp, error: unknown): string {
  const categoryText = op.kind === 'categoryRecipe' ? categoryRecipeErrorText(error, op.add) : undefined
  if (categoryText) return categoryText
  if (isStaleError(error)) return STALE_RECIPE_TEXT
  return isBareHttpStatus(error) ? 'Vom Server abgelehnt.' : (userErrorText(error) ?? String(error))
}

async function conflictEntry(
  userId: number,
  op: QueuedOp,
  error: unknown,
  key: string,
  status: number | undefined,
): Promise<Conflict> {
  const tempId = op.kind === 'create' ? op.tempId : null
  const recipeId = recipeOf(op)
  const named = op.kind === 'categoryRecipe' ? op.recipeId : recipeId
  const [recipe, categories, ingredients] = await Promise.all([
    named !== null ? readCachedRecipe(userId, named) : undefined,
    op.kind === 'categoryRecipes' ? readCatalog<UserCategory[]>(userId, 'categories') : undefined,
    op.kind === 'create' || op.kind === 'update' ? readCatalog<Ingredient[]>(userId, 'ingredients') : undefined,
  ])
  const names = new Map((ingredients ?? []).map((i) => [i.id, i.name]))
  const now = Date.now()
  return {
    ...describeOp(op, {
      recipeName: recipe?.name,
      categoryName: op.kind === 'categoryRecipes' ? categories?.find((c) => c.id === op.categoryId)?.name : undefined,
      ingredientName: (id) => names.get(id),
    }),
    id: `${now}-${key}`,
    recipeId: tempId !== null ? null : recipeId,
    message: conflictMessage(op, error),
    at: now,
    ...(tempId !== null && { tempId }),
    ...(status !== undefined && { status }),
  }
}

// inFlight stays set until the op leaves the queue in the serial step: cleared earlier, a fresh edit could merge into
// the rejected op and vanish with it.
async function rejected(userId: number, op: QueuedOp, error: unknown, startedIn: number, status?: number) {
  const tempId = op.kind === 'create' ? op.tempId : null
  const recipeId = recipeOf(op)
  const conflict = await serial(async () => {
    if (startedIn !== generation) return null
    let next = ops.filter((o) => o.seq !== op.seq)
    // Later edits of a recipe changed elsewhere carry the same outdated base and would each fail on their own: one
    // entry with the newest of them instead (a PUT replaces everything).
    const followers =
      op.kind === 'update' && isStaleError(error) ? next.filter((o) => o.kind === 'update' && o.id === op.id) : []
    next = next.filter((o) => !followers.includes(o))
    const entry = await conflictEntry(userId, followers[followers.length - 1] ?? op, error, String(op.seq), status)
    if (tempId !== null) {
      // The recipe never came to exist: nothing queued for it can succeed.
      next = next
        .filter((o) => (o.kind === 'categoryRecipe' ? o.recipeId : recipeOf(o)) !== tempId)
        .map((o) => (o.kind === 'categoryRecipes' ? { ...o, recipeIds: o.recipeIds.filter((id) => id !== tempId) } : o))
    }
    const nextConflicts = [...conflicts, entry]
    await offlinePut('meta', conflictsKey(userId), nextConflicts)
    inFlight[laneOf(op)] = null
    await store(userId, next)
    setConflicts(nextConflicts)
    // The local copy shows a change the server refused; the next open fetches the server's version. Later edits of
    // the same recipe still waiting keep it, they upload (or fail) on their own. A stale edit took those edits with
    // it, and what else may wait (a rating) doesn't show in the copy: it goes either way.
    if (
      recipeId !== null &&
      (tempId !== null || followers.length > 0 || isStaleError(error) || !hasPendingOps([recipeId]))
    )
      await removeCachedRecipeInStep(userId, recipeId).catch(() => {})
    return entry
  })
  if (!conflict) return
  // Emitted before the next serial step starts (serial() chains through a .catch, one tick later), so a listener
  // aborting a write still waiting for the queue stops it in enqueue. No await may go in between.
  emit({ type: 'conflict', conflict, kind: op.kind })
}

// A live PUT refused as stale (#558): the same entry and event as a refused upload, the queue stays as it is. Also
// without offline mode; if the store can't keep the entry, the editor still hears of it.
// `userId` is the one the PUT was sent for; a sign-out or „Cache leeren“ since then drops the entry (like `rejected`).
export async function recordConflict(userId: number, op: NewOp, error: unknown, status?: number): Promise<void> {
  const queued = { ...op, seq: 0 } as QueuedOp
  const recipeId = recipeOf(op)
  const startedIn = generation
  let conflict: Conflict | null
  try {
    await ensureQueueLoaded(userId)
    conflict = await serial(async () => {
      if (startedIn !== generation || loadedFor !== userId) return null
      const entry = await conflictEntry(userId, queued, error, 'live', status)
      const nextConflicts = [...conflicts, entry]
      await offlinePut('meta', conflictsKey(userId), nextConflicts)
      setConflicts(nextConflicts)
      if (recipeId !== null) await removeCachedRecipeInStep(userId, recipeId).catch(() => {})
      return entry
    })
  } catch {
    if (startedIn !== generation) return
    const now = Date.now()
    conflict = {
      ...describeOp(queued, { ingredientName: () => undefined }),
      id: `${now}-live`,
      recipeId,
      message: conflictMessage(queued, error),
      at: now,
      ...(status !== undefined && { status }),
    }
  }
  if (conflict) emit({ type: 'conflict', conflict, kind: op.kind })
}

export function dismissConflict(userId: number, id: string): Promise<void> {
  return serial(async () => {
    if (loadedFor !== userId) return
    const next = conflicts.filter((c) => c.id !== id)
    await offlinePut('meta', conflictsKey(userId), next)
    setConflicts(next)
  })
}
