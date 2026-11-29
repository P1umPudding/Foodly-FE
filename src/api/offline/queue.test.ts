import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { NetworkError } from '../http'
import type { CreateRecipe, Recipe } from '../protocol'
import { cacheRecipe, readCachedRecipe } from './cache'
import { clearOfflineStore } from './db'
import {
  enqueue,
  enqueueOp,
  flushQueue,
  nextTempId,
  onQueueEvent,
  queueState,
  resetQueueState,
  resolveRecipeId,
  type QueuedOp,
  type UploadDeps,
} from './queue'

const ME = 3
const body = (name: string) => ({ name, sections: [], images: [], mainImage: null }) as unknown as CreateRecipe
const recipe = (id: number, name: string) =>
  ({ id, name, mainImage: null, images: [], sections: [] }) as unknown as Recipe

describe('enqueueOp', () => {
  it('collapses edits of one recipe into one update, in its place', () => {
    let ops: QueuedOp[] = []
    ops = enqueueOp(ops, { kind: 'update', id: 1, input: body('a') })
    ops = enqueueOp(ops, { kind: 'delete', id: 2 })
    ops = enqueueOp(ops, { kind: 'update', id: 1, input: body('b') })
    expect(ops.map((o) => o.kind)).toEqual(['update', 'delete'])
    expect(ops[0]).toMatchObject({ id: 1, input: { name: 'b' } })
  })

  it('folds edits of an offline-created recipe into its create', () => {
    let ops = enqueueOp([], { kind: 'create', tempId: -1, input: body('neu') })
    ops = enqueueOp(ops, { kind: 'update', id: -1, input: body('neu 2') })
    expect(ops).toEqual([{ seq: 1, kind: 'create', tempId: -1, input: body('neu 2') }])
  })

  it('never merges into the op being sent', () => {
    const ops = enqueueOp([], { kind: 'create', tempId: -1, input: body('neu') })
    const next = enqueueOp(ops, { kind: 'update', id: -1, input: body('während') }, ops[0].seq)
    expect(next.map((o) => o.kind)).toEqual(['create', 'update'])
  })

  it('deleting an offline-created recipe drops every trace of it', () => {
    let ops = enqueueOp([], { kind: 'create', tempId: -1, input: body('neu') })
    ops = enqueueOp(ops, { kind: 'categoryRecipes', categoryId: 5, recipeIds: [1, -1] })
    ops = enqueueOp(ops, { kind: 'delete', id: -1 })
    expect(ops).toEqual([{ seq: 2, kind: 'categoryRecipes', categoryId: 5, recipeIds: [1] }])
  })

  it('a delete replaces pending edits of a server recipe', () => {
    let ops = enqueueOp([], { kind: 'update', id: 1, input: body('a') })
    ops = enqueueOp(ops, { kind: 'delete', id: 1 })
    expect(ops.map((o) => o.kind)).toEqual(['delete'])
  })

  it('a newer category list moves behind a create it references', () => {
    let ops = enqueueOp([], { kind: 'categoryRecipes', categoryId: 5, recipeIds: [1] })
    ops = enqueueOp(ops, { kind: 'create', tempId: -1, input: body('neu') })
    ops = enqueueOp(ops, { kind: 'categoryRecipes', categoryId: 5, recipeIds: [1, -1] })
    expect(ops.map((o) => o.kind)).toEqual(['create', 'categoryRecipes'])
  })
})

describe('flushQueue', () => {
  let deps: { [K in keyof UploadDeps]-?: Mock<NonNullable<UploadDeps[K]>> }
  let calls: string[]

  beforeEach(async () => {
    await clearOfflineStore()
    resetQueueState()
    calls = []
    deps = {
      createRecipe: vi.fn(async (input: CreateRecipe) => {
        calls.push(`POST ${input.name}`)
        return recipe(42, input.name)
      }),
      updateRecipe: vi.fn(async (id: number, input: CreateRecipe) => {
        calls.push(`PUT ${id} ${input.name}`)
        return recipe(id, input.name)
      }),
      deleteRecipe: vi.fn(async (id: number) => {
        calls.push(`DELETE ${id}`)
      }),
      setCategoryRecipes: vi.fn(async (id: number, ids: number[]) => {
        calls.push(`PUT cat ${id} ${ids.join(',')}`)
      }),
      setRating: vi.fn(async () => {}),
    }
  })

  it('AC1: several offline edits upload as exactly one PUT, in order', async () => {
    await enqueue(ME, { kind: 'delete', id: 7 })
    await enqueue(ME, { kind: 'update', id: 1, input: body('a') })
    await enqueue(ME, { kind: 'update', id: 1, input: body('b') })
    await enqueue(ME, { kind: 'update', id: 1, input: body('c') })
    expect(queueState().pending).toBe(2)

    expect(await flushQueue(ME, deps)).toBe(true)
    expect(calls).toEqual(['DELETE 7', 'PUT 1 c'])
    expect(queueState()).toEqual({ pending: 0, failed: null })
  })

  it('AC2: an offline-created recipe gets the real id everywhere', async () => {
    const tempId = await nextTempId(ME)
    expect(tempId).toBe(-1)
    await cacheRecipe(ME, recipe(tempId, 'neu'))
    await enqueue(ME, { kind: 'create', tempId, input: body('neu') })
    await enqueue(ME, { kind: 'update', id: tempId, input: body('neu 2') })
    await enqueue(ME, { kind: 'categoryRecipes', categoryId: 5, recipeIds: [tempId] })
    const events: unknown[] = []
    onQueueEvent((e) => events.push(e))

    await flushQueue(ME, deps)
    expect(calls).toEqual(['POST neu 2', 'PUT cat 5 42'])
    expect(resolveRecipeId(tempId)).toBe(42)
    expect(await readCachedRecipe(ME, tempId)).toBeUndefined()
    expect((await readCachedRecipe(ME, 42))?.id).toBe(42)
    expect(events).toContainEqual({ type: 'idChanged', tempId: -1, realId: 42 })
    // Temp ids keep counting down, so a new offline recipe never reuses an uploaded one's id.
    expect(await nextTempId(ME)).toBe(-2)
    // An op queued through the old id lands on the real recipe.
    expect(await enqueue(ME, { kind: 'update', id: tempId, input: body('später') })).toBe(42)
  })

  it('an edit made while the create is on the wire is not lost', async () => {
    await enqueue(ME, { kind: 'create', tempId: -1, input: body('neu') })
    let release!: () => void
    deps.createRecipe.mockImplementation(async (input: CreateRecipe) => {
      await new Promise<void>((r) => {
        release = r
      })
      calls.push(`POST ${input.name}`)
      return recipe(42, input.name)
    })
    const run = flushQueue(ME, deps)
    await vi.waitFor(() => expect(deps.createRecipe).toHaveBeenCalled())
    await enqueue(ME, { kind: 'update', id: -1, input: body('während') })
    release()
    await run
    expect(calls).toEqual(['POST neu', 'PUT 42 während'])
  })

  it('AC3: a failed upload stays in the queue with everything after it', async () => {
    await enqueue(ME, { kind: 'update', id: 1, input: body('a') })
    await enqueue(ME, { kind: 'delete', id: 2 })
    deps.updateRecipe.mockRejectedValueOnce(new Error('Rezept nicht gefunden'))

    expect(await flushQueue(ME, deps)).toBe(false)
    expect(deps.deleteRecipe).not.toHaveBeenCalled()
    expect(queueState()).toEqual({ pending: 2, failed: 'Rezept nicht gefunden' })

    // Survives a reload, and the next run gets through.
    resetQueueState()
    await flushQueue(ME, deps)
    expect(calls).toEqual(['PUT 1 a', 'DELETE 2'])
    expect(queueState()).toEqual({ pending: 0, failed: null })
  })

  it('a network error keeps the op as waiting, not failed', async () => {
    await enqueue(ME, { kind: 'delete', id: 2 })
    deps.deleteRecipe.mockRejectedValueOnce(new NetworkError(new TypeError('fetch')))
    await flushQueue(ME, deps)
    expect(queueState()).toEqual({ pending: 1, failed: null })
  })

  it('a call during a run adds a pass instead of being dropped', async () => {
    await enqueue(ME, { kind: 'delete', id: 1 })
    let release!: () => void
    deps.deleteRecipe.mockImplementationOnce(async (id: number) => {
      await new Promise<void>((r) => {
        release = r
      })
      calls.push(`DELETE ${id}`)
    })
    const run = flushQueue(ME, deps)
    await vi.waitFor(() => expect(deps.deleteRecipe).toHaveBeenCalled())
    await enqueue(ME, { kind: 'delete', id: 2 })
    void flushQueue(ME, deps)
    release()
    await run
    expect(calls).toEqual(['DELETE 1', 'DELETE 2'])
  })
})
