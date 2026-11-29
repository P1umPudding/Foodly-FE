// Offline changes waiting for upload (O3), one ordered list per user in the `queue` store. Writes made without
// network land here and take effect locally at once; the upload replays them in order. PUT is a full replace, so
// consecutive edits of one recipe collapse into one op. A recipe created offline gets a negative temp id until the
// server assigns the real one, which an alias map then resolves everywhere.
import { NetworkError } from '../http'
import type { CreateRecipe, Recipe, RecipeId, UserCategoryId } from '../protocol'
import { renameCachedRecipe, cacheRecipe, serial } from './cache'
import { offlineGet, offlinePut } from './db'
import { markReachable } from './status'

export type QueuedOp =
  | { seq: number; kind: 'create'; tempId: RecipeId; input: CreateRecipe }
  | { seq: number; kind: 'update'; id: RecipeId; input: CreateRecipe }
  | { seq: number; kind: 'delete'; id: RecipeId }
  | { seq: number; kind: 'categoryRecipes'; categoryId: UserCategoryId; recipeIds: RecipeId[] }
  // Mock mode only: in REST mode ratings are a localStorage stub that works offline anyway.
  | { seq: number; kind: 'rating'; id: RecipeId; rating: number | null }

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
export type NewOp = DistributiveOmit<QueuedOp, 'seq'>

export const isTempId = (id: RecipeId) => id < 0

function recipeOf(op: NewOp): RecipeId | null {
  if (op.kind === 'create') return op.tempId
  if (op.kind === 'categoryRecipes') return null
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
    if (create) return ops.map((o) => (o === create ? { ...o, input: op.input } : o))
    const update = ops.find((o) => o.kind === 'update' && o.id === op.id && idle(o))
    if (update) return ops.map((o) => (o === update ? { ...o, input: op.input } : o))
    return append(ops)
  }
  if (op.kind === 'rating') {
    const rating = ops.find((o) => o.kind === 'rating' && o.id === op.id && idle(o))
    if (rating) return ops.map((o) => (o === rating ? { ...o, rating: op.rating } : o))
    return append(ops)
  }
  if (op.kind === 'categoryRecipes') {
    // Appended, never replaced in place: an earlier position could put it ahead of a create it references.
    return append(ops.filter((o) => !(o.kind === 'categoryRecipes' && o.categoryId === op.categoryId && idle(o))))
  }
  if (op.kind === 'delete') {
    const ofRecipe = (o: QueuedOp) => o.kind !== 'categoryRecipes' && recipeOf(o) === op.id && idle(o)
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

function rewriteTempId(ops: QueuedOp[], tempId: RecipeId, realId: RecipeId): QueuedOp[] {
  const swap = (id: RecipeId) => (id === tempId ? realId : id)
  return ops.map((o) => {
    if (o.kind === 'categoryRecipes') return { ...o, recipeIds: o.recipeIds.map(swap) }
    if (o.kind === 'create') return o
    return { ...o, id: swap(o.id) }
  })
}

// --- State: persisted queue, in-memory mirror for synchronous reads ---------------------------------------------

const queueKey = (userId: number) => String(userId)
const tempIdKey = (userId: number) => `${userId}:tempId`
const aliasKey = (userId: number) => `${userId}:aliases`

export type QueueState = { pending: number; failed: string | null }
export type QueueEvent =
  | { type: 'idChanged'; tempId: RecipeId; realId: RecipeId }
  | { type: 'uploaded'; kinds: QueuedOp['kind'][] }

let loadedFor: number | null = null
let loading: { userId: number; done: Promise<void> } | null = null
// Bumped by every reset: a load or an upload step that started before it must not bring cleared data back.
let generation = 0
let ops: QueuedOp[] = []
let aliases = new Map<RecipeId, RecipeId>()
let state: QueueState = { pending: 0, failed: null }
let inFlight: number | null = null
const stateListeners = new Set<() => void>()
const eventListeners = new Set<(event: QueueEvent) => void>()

function setState(next: Partial<QueueState>) {
  const merged = { ...state, ...next }
  if (merged.pending === state.pending && merged.failed === state.failed) return
  state = merged
  stateListeners.forEach((fn) => fn())
}
const emit = (event: QueueEvent) => eventListeners.forEach((fn) => fn(event))

export const queueState = (): QueueState => state
export function subscribeQueue(fn: () => void): () => void {
  stateListeners.add(fn)
  return () => stateListeners.delete(fn)
}
export function onQueueEvent(fn: (event: QueueEvent) => void): () => void {
  eventListeners.add(fn)
  return () => eventListeners.delete(fn)
}

// Null when the mirror is already loaded, so callers can stay synchronous on the common path.
export function ensureQueueLoaded(userId: number): Promise<void> | null {
  if (loadedFor === userId) return null
  if (loading?.userId === userId) return loading.done
  const startedIn = generation
  const done = (async () => {
    const [stored, storedAliases] = await Promise.all([
      offlineGet<QueuedOp[]>('queue', queueKey(userId)),
      offlineGet<Record<string, RecipeId>>('meta', aliasKey(userId)),
    ])
    if (startedIn !== generation) return
    ops = stored ?? []
    aliases = new Map(Object.entries(storedAliases ?? {}).map(([temp, real]) => [Number(temp), real]))
    loadedFor = userId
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
  ops = []
  aliases = new Map()
  inFlight = null
  setState({ pending: 0, failed: null })
}

export const resolveRecipeId = (id: RecipeId): RecipeId => aliases.get(id) ?? id
export function tempIdFor(realId: RecipeId): RecipeId | null {
  for (const [temp, real] of aliases) if (real === realId) return temp
  return null
}

export function hasPendingOps(recipeIds: RecipeId[], categoryId?: UserCategoryId): boolean {
  return ops.some((o) =>
    o.kind === 'categoryRecipes' ? o.categoryId === categoryId : recipeIds.includes(recipeOf(o) as RecipeId),
  )
}

export const hasPendingCategoryOps = () => ops.some((o) => o.kind === 'categoryRecipes')

export function pendingRecipeIds(): Set<RecipeId> {
  return new Set(ops.map(recipeOf).filter((id): id is RecipeId => id !== null))
}

async function store(userId: number, next: QueuedOp[]) {
  await offlinePut('queue', queueKey(userId), next)
  ops = next
  setState({ pending: next.length })
}

// Ids go through the alias map inside the write step: a create that finished uploading between the caller's
// resolve and this step would otherwise leave a temp id behind, which the server rejects and which stops the queue.
// Resolves the recipe id the op was queued under.
function withAliases(op: NewOp): NewOp {
  if (op.kind === 'create') return op
  if (op.kind === 'categoryRecipes') return { ...op, recipeIds: op.recipeIds.map(resolveRecipeId) }
  return { ...op, id: resolveRecipeId(op.id) }
}

export async function enqueue(userId: number, op: NewOp): Promise<RecipeId | null> {
  await ensureQueueLoaded(userId)
  return serial(async () => {
    const resolved = withAliases(op)
    await store(userId, enqueueOp(ops, resolved, inFlight))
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
  updateRecipe: (id: RecipeId, input: CreateRecipe) => Promise<Recipe>
  deleteRecipe: (id: RecipeId) => Promise<void>
  setCategoryRecipes: (id: UserCategoryId, recipeIds: RecipeId[]) => Promise<unknown>
  setRating?: (id: RecipeId, rating: number | null) => Promise<unknown>
}

function send(op: QueuedOp, deps: UploadDeps): Promise<unknown> {
  switch (op.kind) {
    case 'create':
      return deps.createRecipe(op.input)
    case 'update':
      return deps.updateRecipe(op.id, op.input)
    case 'delete':
      return deps.deleteRecipe(op.id)
    case 'categoryRecipes':
      return deps.setCategoryRecipes(op.categoryId, op.recipeIds)
    case 'rating':
      return deps.setRating ? deps.setRating(op.id, op.rating) : Promise.resolve()
  }
}

let flushing: Promise<boolean> | null = null
let dirty = false

// Strictly in order. The first failure stops the run and keeps that op and all after it: a network error counts as
// still waiting, anything else is shown as failed until a later run gets through (conflicts are O4, #357).
// Resolves whether anything was uploaded. A call during a run asks for one more pass instead of being dropped.
export function flushQueue(userId: number, deps: UploadDeps): Promise<boolean> {
  if (flushing) {
    dirty = true
    return flushing
  }
  flushing = (async () => {
    await ensureQueueLoaded(userId)
    const startedIn = generation
    const sent: QueuedOp['kind'][] = []
    do {
      dirty = false
      for (;;) {
        const head = await serial(async () => {
          const op = ops[0]
          inFlight = op?.seq ?? null
          return op
        })
        if (!head || startedIn !== generation) break
        let result: unknown
        try {
          result = await send(head, deps)
        } catch (e) {
          inFlight = null
          const network = e instanceof NetworkError
          markReachable(!network)
          if (!network) setState({ failed: e instanceof Error ? e.message : String(e) })
          if (sent.length) emit({ type: 'uploaded', kinds: sent })
          return sent.length > 0
        }
        markReachable(true)
        sent.push(head.kind)
        await uploaded(userId, head, result, startedIn)
      }
    } while (dirty)
    setState({ failed: null })
    if (sent.length) emit({ type: 'uploaded', kinds: sent })
    return sent.length > 0
  })().finally(() => {
    flushing = null
  })
  return flushing
}

async function uploaded(userId: number, op: QueuedOp, result: unknown, startedIn: number) {
  const tempId = op.kind === 'create' ? op.tempId : null
  const created = tempId !== null ? (result as Recipe) : null
  const current = await serial(async () => {
    // Cleared (sign-out, „Cache leeren“) while the request was out: nothing to write back.
    if (startedIn !== generation) return false
    let next = ops.filter((o) => o.seq !== op.seq)
    if (created && tempId !== null) {
      next = rewriteTempId(next, tempId, created.id)
      aliases.set(tempId, created.id)
      await offlinePut('meta', aliasKey(userId), Object.fromEntries(aliases))
    }
    inFlight = null
    await store(userId, next)
    return true
  })
  if (!current) return
  if (created && tempId !== null) {
    await renameCachedRecipe(userId, tempId, created, hasPendingOps([created.id])).catch(() => {})
    emit({ type: 'idChanged', tempId, realId: created.id })
  } else if (op.kind === 'update' && !hasPendingOps([op.id])) {
    // The server's answer is the truth unless newer local edits are already waiting.
    await cacheRecipe(userId, result as Recipe, { onlyIfCached: true }).catch(() => {})
  }
}
