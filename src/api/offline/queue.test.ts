import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, onTestFinished, vi, type Mock } from 'vitest'
import { ApiError, NetworkError } from '../http'
import type { CreateRecipe, Recipe } from '../protocol'
import { cacheRecipe, readCachedRecipe, writeCatalog } from './cache'
import { STALE_RECIPE_TEXT } from './conflicts'
import { clearOfflineStore, offlineGet, offlinePut } from './db'
import {
  dismissConflict,
  enqueue,
  enqueueOp,
  ensureQueueLoaded,
  flushQueue,
  latestBase,
  nextTempId,
  onQueueEvent,
  onTempIdResolved,
  queueConflicts,
  queuedTicks,
  queueState,
  recordConflict,
  rememberStamp,
  resetQueueState,
  resolveRecipeId,
  type QueuedOp,
  type UploadDeps,
} from './queue'

import { NOT_SHAREABLE_TEXT } from '../categoryErrors'
const ME = 3
const body = (name: string) =>
  ({ name, sections: [], images: [], mainImage: null, notes: [] }) as unknown as CreateRecipe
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

  it('keeps the nutrition of a create when a later save leaves it out (absent = keep)', () => {
    const nutrition = { kcal: 100, fat: 1, carbs: 2, protein: 3 }
    let ops: QueuedOp[] = []
    ops = enqueueOp(ops, { kind: 'create', tempId: -1, input: { ...body('a'), nutrition } })
    ops = enqueueOp(ops, { kind: 'update', id: -1, input: body('b') })
    expect(ops).toHaveLength(1)
    expect(ops[0]).toMatchObject({ kind: 'create', input: { name: 'b', nutrition } })

    ops = enqueueOp(ops, { kind: 'update', id: -1, input: { ...body('c'), nutrition: null } })
    expect(ops[0]).toMatchObject({ input: { name: 'c', nutrition: null } })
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

const put = (recipeId: number, add = true, categoryId = 5) =>
  ({ kind: 'categoryRecipe', categoryId, recipeId, add, categoryName: 'Suppen' }) as const

describe('one recipe into a category or out of it (#885)', () => {
  const kept = (ops: QueuedOp[]) => ops.map((o) => o.kind === 'categoryRecipe' && [o.categoryId, o.recipeId, o.add])

  it('the last word per recipe and category counts, unless the first is being sent', () => {
    const ops = [put(1), put(2), put(1, true, 6)].reduce<QueuedOp[]>((list, op) => enqueueOp(list, op), [])
    expect(kept(enqueueOp(ops, put(1, false)))).toEqual([
      [5, 2, true],
      [6, 1, true],
      [5, 1, false],
    ])
    expect(enqueueOp(ops, put(1, false), ops[0].seq)).toHaveLength(4)
  })

  it('goes with its recipe', () => {
    const ops = enqueueOp(enqueueOp([], { kind: 'create', tempId: -1, input: body('neu') }), put(-1))
    expect(enqueueOp(ops, { kind: 'delete', id: -1 })).toEqual([])
    expect(enqueueOp(enqueueOp([], put(3)), { kind: 'delete', id: 3 }).map((o) => o.kind)).toEqual(['delete'])
  })
})

const tick = (itemId: number, checked: boolean) =>
  ({ kind: 'shoppingCheck', listId: 4, itemId, checked, name: `Artikel ${itemId}` }) as const

it('#827: ticks of one item collapse into the last state, unless the first is being sent', () => {
  const ops = enqueueOp(enqueueOp([], tick(7, true)), tick(8, true))
  expect(enqueueOp(ops, tick(7, false)).map((o) => o.kind === 'shoppingCheck' && [o.itemId, o.checked])).toEqual([
    [8, true],
    [7, false],
  ])
  expect(enqueueOp(ops, tick(7, false), ops[0].seq)).toHaveLength(3)
})

describe('flushQueue', () => {
  let deps: {
    [K in Exclude<keyof UploadDeps, 'isConflict' | 'isGone' | 'statusOf'>]-?: Mock<NonNullable<UploadDeps[K]>>
  }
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
      addToCategory: vi.fn(async (id: number, recipeId: number) => {
        calls.push(`ADD ${recipeId} to ${id}`)
      }),
      removeFromCategory: vi.fn(async (id: number, recipeId: number) => {
        calls.push(`REMOVE ${recipeId} from ${id}`)
      }),
      setRating: vi.fn(async () => {}),
      checkItem: vi.fn(async (_list: number, id: number, checked: boolean) => {
        calls.push(`TICK ${id} ${checked}`)
      }),
    }
  })

  describe('ticks (#827)', () => {
    it('go ahead of recipe changes, alone when only they are allowed', async () => {
      await enqueue(ME, { kind: 'update', id: 1, input: body('a') })
      await enqueue(ME, tick(7, true))
      expect([...queuedTicks()]).toEqual([[7, true]])
      await flushQueue(ME, deps, 'ticks')
      expect(calls).toEqual(['TICK 7 true'])
      expect(queueState().pending).toBe(1)
      expect(queuedTicks().size).toBe(0)
      await flushQueue(ME, deps)
      expect(calls).toEqual(['TICK 7 true', 'PUT 1 a'])
    })

    it('a full upload asked for during a run for ticks is not lost', async () => {
      await enqueue(ME, { kind: 'update', id: 1, input: body('a') })
      await enqueue(ME, tick(7, true))
      await Promise.all([flushQueue(ME, deps, 'ticks'), flushQueue(ME, deps)])
      expect(calls).toEqual(['TICK 7 true', 'PUT 1 a'])
    })

    it('a change during the upload of the same item goes out afterwards', async () => {
      await enqueue(ME, tick(7, true))
      deps.checkItem.mockImplementationOnce(async () => {
        calls.push('TICK 7 true')
        await enqueue(ME, tick(7, false))
      })
      await flushQueue(ME, deps, 'ticks')
      expect(calls).toEqual(['TICK 7 true', 'TICK 7 false'])
    })

    it('the last state wins after an upload failed with a later change behind it', async () => {
      await enqueue(ME, tick(7, true))
      deps.checkItem.mockImplementationOnce(async () => {
        await enqueue(ME, tick(7, false))
        throw new NetworkError('weg')
      })
      await flushQueue(ME, deps, 'ticks')
      await enqueue(ME, tick(7, true))
      expect([...queuedTicks()]).toEqual([[7, true]])
      await flushQueue(ME, deps, 'ticks')
      expect(calls).toEqual(['TICK 7 true'])
    })

    it('go out while a recipe change hangs, and after one failed', async () => {
      await enqueue(ME, { kind: 'update', id: 1, input: body('a') })
      let fail = (_: Error) => {}
      deps.updateRecipe.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
      const all = flushQueue(ME, deps)
      await vi.waitFor(() => expect(deps.updateRecipe).toHaveBeenCalled())
      await enqueue(ME, tick(7, true))
      await flushQueue(ME, deps, 'ticks')
      expect(calls).toEqual(['TICK 7 true'])
      fail(new ApiError('kaputt', 500, 'INTERNAL'))
      await all
      await enqueue(ME, tick(8, true))
      await flushQueue(ME, deps, 'ticks')
      expect(calls).toEqual(['TICK 7 true', 'TICK 8 true'])
      expect(queueState().failed).not.toBeNull()
    })

    it('keep another tab’s waiting ticks', async () => {
      await enqueue(ME, tick(7, true))
      const other = { seq: 2, ...tick(8, true), uid: 'other tab' }
      const stored = await offlineGet<unknown[]>('queue', String(ME))
      await offlinePut('queue', String(ME), [...stored!, other])
      await enqueue(ME, tick(9, true))
      resetQueueState()
      await ensureQueueLoaded(ME)
      expect([...queuedTicks().keys()].sort()).toEqual([7, 8, 9])
      await flushQueue(ME, deps, 'ticks')
      expect(await offlineGet('queue', String(ME))).toEqual([])
    })

    it('a newer tick replaces another tab’s of the same item', async () => {
      await ensureQueueLoaded(ME)
      await offlinePut('queue', String(ME), [{ seq: 1, ...tick(7, true), uid: 'other tab' }])
      await enqueue(ME, tick(7, false))
      resetQueueState()
      await ensureQueueLoaded(ME)
      expect(queueState().pending).toBe(1)
      expect([...queuedTicks()]).toEqual([[7, false]])
    })

    it('drops a 404 silently and sends the rest; another refusal becomes a conflict entry', async () => {
      for (const id of [7, 8, 9]) await enqueue(ME, tick(id, true))
      deps.checkItem
        .mockRejectedValueOnce(new ApiError('weg', 404, 'NOT_FOUND'))
        .mockRejectedValueOnce(new ApiError('nein', 403, 'FORBIDDEN'))
      await flushQueue(ME, deps, 'ticks')
      expect(calls).toEqual(['TICK 9 true'])
      expect(queueState().pending).toBe(0)
      expect(queueConflicts().map((c) => c.name)).toEqual(['Artikel 8'])
    })

    it('wait on after a failure and leave a recipe’s failure shown', async () => {
      await enqueue(ME, { kind: 'update', id: 1, input: body('a') })
      deps.updateRecipe.mockRejectedValueOnce(new ApiError('kaputt', 500, 'INTERNAL'))
      await flushQueue(ME, deps)
      const { failed } = queueState()
      expect(failed).not.toBeNull()
      await enqueue(ME, tick(7, true))
      await flushQueue(ME, deps, 'ticks')
      expect(queueState()).toEqual({ pending: 1, failed })
      await enqueue(ME, tick(7, false))
      deps.checkItem.mockRejectedValueOnce(new NetworkError('weg'))
      await flushQueue(ME, deps, 'ticks')
      expect([...queuedTicks()]).toEqual([[7, false]])
    })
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

  it('a new recipe goes into the category under its real id (#885)', async () => {
    await enqueue(ME, { kind: 'create', tempId: -1, input: body('neu') })
    await enqueue(ME, put(-1))
    await flushQueue(ME, deps)
    expect(calls).toEqual(['POST neu', 'ADD 42 to 5'])
    // Through the old id, too.
    await enqueue(ME, put(-1, false))
    await flushQueue(ME, deps)
    expect(calls[2]).toBe('REMOVE 42 from 5')
  })

  it('reports the real id of an offline-created recipe as soon as the alias exists (#452)', async () => {
    await enqueue(ME, { kind: 'create', tempId: -1, input: body('neu') })
    const resolved: unknown[] = []
    onTestFinished(
      onTempIdResolved((userId, tempId, realId) => resolved.push([userId, tempId, realId, resolveRecipeId(tempId)])),
    )

    await flushQueue(ME, deps)
    expect(resolved).toEqual([[ME, -1, 42, 42]])
  })

  it('does not report a real id when the store was cleared while the create was on the wire', async () => {
    await enqueue(ME, { kind: 'create', tempId: -1, input: body('neu') })
    let release!: () => void
    deps.createRecipe.mockImplementation(async (input: CreateRecipe) => {
      await new Promise<void>((r) => {
        release = r
      })
      return recipe(42, input.name)
    })
    const listener = vi.fn()
    onTestFinished(onTempIdResolved(listener))
    const run = flushQueue(ME, deps)
    await vi.waitFor(() => expect(deps.createRecipe).toHaveBeenCalled())
    resetQueueState()
    release()
    await run
    expect(listener).not.toHaveBeenCalled()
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

  describe('conflicts (O4)', () => {
    const conflict = (status = 409, message = 'Rezept wurde geändert') => new ApiError(message, status)

    it('AC1: a rejected edit becomes a conflict entry and the queue goes on', async () => {
      await cacheRecipe(ME, recipe(1, 'Linsensuppe'))
      await enqueue(ME, { kind: 'update', id: 1, input: body('Linsensuppe scharf') })
      await enqueue(ME, { kind: 'delete', id: 2 })
      deps.updateRecipe.mockRejectedValueOnce(conflict())
      const events: unknown[] = []
      onQueueEvent((e) => events.push(e))

      expect(await flushQueue(ME, deps)).toBe(true)
      expect(deps.deleteRecipe).toHaveBeenCalledWith(2)
      expect(queueState()).toEqual({ pending: 0, failed: null })
      expect(queueConflicts()).toEqual([
        expect.objectContaining({
          recipeId: 1,
          name: 'Linsensuppe scharf',
          action: 'Rezept bearbeiten',
          message: 'Rezept wurde geändert',
          text: expect.stringContaining('Linsensuppe scharf'),
          status: 409,
        }),
      ])
      expect(queueConflicts()[0]).not.toHaveProperty('tempId')
      expect(events).toContainEqual(expect.objectContaining({ type: 'conflict', kind: 'update' }))
      // The refused local version is dropped, so the next open shows the server's.
      expect(await readCachedRecipe(ME, 1)).toBeUndefined()
    })

    it('5xx and an expired session stop the queue without an entry', async () => {
      await enqueue(ME, { kind: 'delete', id: 2 })
      deps.deleteRecipe.mockRejectedValueOnce(new ApiError('Serverfehler', 500))
      await flushQueue(ME, deps)
      expect(queueState()).toEqual({ pending: 1, failed: 'Serverfehler' })
      expect(queueConflicts()).toEqual([])
      deps.deleteRecipe.mockRejectedValueOnce(new ApiError('Unauthorized', 401))
      await flushQueue(ME, deps)
      expect(queueState()).toEqual({ pending: 1, failed: 'Unauthorized' })
      expect(queueConflicts()).toEqual([])
    })

    it('never stores a bare HTTP status as the text', async () => {
      await enqueue(ME, { kind: 'delete', id: 2 })
      deps.deleteRecipe.mockRejectedValueOnce(new ApiError('HTTP 500', 500))
      await flushQueue(ME, deps)
      expect(queueState().failed).toBe('Serverfehler')
      await cacheRecipe(ME, recipe(1, 'Linsensuppe'))
      await enqueue(ME, { kind: 'update', id: 1, input: body('Linsensuppe scharf') })
      deps.deleteRecipe.mockResolvedValueOnce(undefined)
      deps.updateRecipe.mockRejectedValueOnce(conflict(422, 'HTTP 422'))
      await flushQueue(ME, deps)
      expect(queueConflicts()).toEqual([expect.objectContaining({ message: 'Vom Server abgelehnt.', status: 422 })])
    })

    it('a delete of a recipe that is already gone counts as uploaded', async () => {
      await enqueue(ME, { kind: 'delete', id: 2, name: 'Alt' })
      deps.deleteRecipe.mockRejectedValueOnce(new ApiError('not found', 404))
      expect(await flushQueue(ME, deps)).toBe(true)
      expect(queueState()).toEqual({ pending: 0, failed: null })
      expect(queueConflicts()).toEqual([])
    })

    it('a removal from a category that is gone counts as uploaded, an addition does not (#885)', async () => {
      await enqueue(ME, put(1, false))
      await enqueue(ME, put(2))
      deps.removeFromCategory.mockRejectedValueOnce(new ApiError('not found', 404))
      deps.addToCategory.mockRejectedValueOnce(new ApiError('not found', 404))
      await flushQueue(ME, deps)
      expect(queueConflicts()).toMatchObject([
        { name: 'Rezept #2', action: 'Zu „Suppen“ hinzufügen', message: expect.stringContaining('gibt es nicht mehr') },
      ])
    })

    it('a recipe the user can’t pass on says why (#885)', async () => {
      await enqueue(ME, put(2))
      deps.addToCategory.mockRejectedValueOnce(new ApiError('no', 422, 'RECIPE_NOT_SHAREABLE', true))
      await flushQueue(ME, deps)
      expect(queueConflicts()[0].message).toBe(NOT_SHAREABLE_TEXT)
    })

    it('a rejected create takes everything queued for its recipe with it', async () => {
      await writeCatalog(ME, 'categories', [{ id: 5, name: 'Suppen' }])
      await cacheRecipe(ME, recipe(-1, 'neu'))
      await enqueue(ME, { kind: 'create', tempId: -1, input: body('neu') })
      await enqueue(ME, { kind: 'rating', id: -1, rating: 4 })
      await enqueue(ME, put(-1))
      await enqueue(ME, { kind: 'categoryRecipes', categoryId: 5, recipeIds: [1, -1] })
      deps.createRecipe.mockRejectedValueOnce(conflict(422, 'Name zu lang'))

      await flushQueue(ME, deps)
      expect(deps.setRating).not.toHaveBeenCalled()
      expect(calls).toEqual(['PUT cat 5 1'])
      expect(queueConflicts()).toHaveLength(1)
      // The temp id lets the editor and the detail page still on it recognise their recipe (#392).
      expect(queueConflicts()[0]).toMatchObject({
        recipeId: null,
        tempId: -1,
        status: 422,
        action: 'Neues Rezept anlegen',
      })
      expect(await readCachedRecipe(ME, -1)).toBeUndefined()
      // The editor still on the temp id gets an error instead of a new conflict on every autosave.
      await expect(enqueue(ME, { kind: 'update', id: -1, input: body('neu 2') })).rejects.toThrow(
        'Rezept wurde nicht übernommen',
      )
      await expect(enqueue(ME, put(-1))).rejects.toThrow('Rezept wurde nicht übernommen')
      // A category list that still holds the temp id saves without it.
      await enqueue(ME, { kind: 'categoryRecipes', categoryId: 5, recipeIds: [1, -1] })
      await flushQueue(ME, deps)
      expect(calls).toEqual(['PUT cat 5 1', 'PUT cat 5 1'])
    })

    it('keeps the local copy while newer edits of the recipe wait', async () => {
      await cacheRecipe(ME, recipe(1, 'a'))
      await enqueue(ME, { kind: 'update', id: 1, input: body('a') })
      let reject!: (e: unknown) => void
      deps.updateRecipe.mockImplementationOnce(
        () =>
          new Promise((_, r) => {
            reject = r
          }),
      )
      const run = flushQueue(ME, deps)
      await vi.waitFor(() => expect(deps.updateRecipe).toHaveBeenCalled())
      // Made while the rejected PUT is on the wire: its own op, not merged into the refused one.
      await enqueue(ME, { kind: 'update', id: 1, input: body('b') })
      reject(conflict())
      await run
      expect(calls).toEqual(['PUT 1 b'])
      expect(queueConflicts()).toHaveLength(1)
      expect(await readCachedRecipe(ME, 1)).toBeDefined()
    })

    it('entries survive a reload until dismissed, and go with a reset', async () => {
      await enqueue(ME, { kind: 'delete', id: 2, name: 'Alt' })
      deps.deleteRecipe.mockRejectedValueOnce(conflict(403, 'Kein Zugriff'))
      await flushQueue(ME, deps)
      const [entry] = queueConflicts()
      expect(entry).toMatchObject({ name: 'Alt', action: 'Rezept löschen' })

      resetQueueState()
      expect(queueConflicts()).toEqual([])
      await ensureQueueLoaded(ME)
      expect(queueConflicts()).toEqual([entry])

      await dismissConflict(ME, entry.id)
      expect(queueConflicts()).toEqual([])
      resetQueueState()
      await ensureQueueLoaded(ME)
      expect(queueConflicts()).toEqual([])
    })

    it('a write aborted by a conflict listener while it waits behind the rejection changes nothing (#427)', async () => {
      await enqueue(ME, { kind: 'update', id: 1, input: body('abgelehnt') })
      deps.updateRecipe.mockRejectedValueOnce(conflict())
      const editor = new AbortController()
      let late: Promise<unknown> | undefined
      // Started right before the rejection is handled, so its queue step waits behind the rejection's: enqueue awaits
      // ensureQueueLoaded first, while rejected() enters serial at once. Should that order ever shift, this fails.
      const isConflict = () => {
        late = enqueue(ME, { kind: 'update', id: 1, input: body('verworfen') }, editor.signal)
        return true
      }
      const stop = onQueueEvent((e) => {
        if (e.type === 'conflict') editor.abort()
      })
      onTestFinished(() => void stop())

      await flushQueue(ME, { ...deps, isConflict })

      await expect(late).rejects.toThrow()
      expect(queueState().pending).toBe(0)
      expect(queueConflicts()).toHaveLength(1)
    })

    it('a reset while the rejection is handled leaves no entry behind', async () => {
      await enqueue(ME, { kind: 'delete', id: 2 })
      let reject!: (e: unknown) => void
      deps.deleteRecipe.mockImplementationOnce(
        () =>
          new Promise((_, r) => {
            reject = r
          }),
      )
      const run = flushQueue(ME, deps)
      await vi.waitFor(() => expect(deps.deleteRecipe).toHaveBeenCalled())
      resetQueueState()
      reject(conflict())
      await run
      expect(queueConflicts()).toEqual([])
    })
  })
})

describe('baseUpdatedAt (#558)', () => {
  const T0 = '2026-12-16T10:00:00.000Z'
  const T1 = '2026-12-16T10:05:00.000Z'
  const T2 = '2026-12-16T10:06:00.000Z'
  const stamped = (id: number, name: string, updatedAt: string) => ({ ...recipe(id, name), updatedAt }) as Recipe
  const stale = () => new ApiError('recipe was changed in the meantime', 409, 'STALE_RECIPE', true)
  let sent: [number, string, string | undefined][]
  let deps: UploadDeps
  let stamps: string[]

  beforeEach(async () => {
    await clearOfflineStore()
    resetQueueState()
    sent = []
    stamps = [T1, T2]
    deps = {
      createRecipe: vi.fn(async (input: CreateRecipe) => stamped(42, input.name, stamps.shift()!)),
      updateRecipe: vi.fn(async (id: number, input: CreateRecipe, base?: string) => {
        sent.push([id, input.name, base])
        return stamped(id, input.name, stamps.shift()!)
      }),
      deleteRecipe: vi.fn(async () => {}),
      setCategoryRecipes: vi.fn(async () => {}),
      addToCategory: vi.fn(async () => {}),
      removeFromCategory: vi.fn(async () => {}),
    }
  })

  // An upload held on the wire until `release` runs.
  function holdNextUpdate() {
    let release!: () => void
    const held = new Promise<void>((r) => {
      release = r
    })
    vi.mocked(deps.updateRecipe).mockImplementationOnce(async (id, input, base) => {
      await held
      sent.push([id, input.name, base])
      return stamped(id, input.name, stamps.shift()!)
    })
    return () => release()
  }

  it('merging edits keeps the oldest base; a merge into a create has none', () => {
    let ops = enqueueOp([], { kind: 'update', id: 1, input: body('a'), base: T0 })
    ops = enqueueOp(ops, { kind: 'update', id: 1, input: body('b'), base: T1 })
    expect(ops).toEqual([{ seq: 1, kind: 'update', id: 1, input: body('b'), base: T0 }])

    ops = enqueueOp([], { kind: 'create', tempId: -1, input: body('neu') })
    ops = enqueueOp(ops, { kind: 'update', id: -1, input: body('neu 2'), base: T0 })
    expect(ops).toEqual([{ seq: 1, kind: 'create', tempId: -1, input: body('neu 2') }])
  })

  it('an update uploads with its base; one without a known updatedAt sends none', async () => {
    await enqueue(ME, { kind: 'update', id: 1, input: body('a'), base: T0 })
    await enqueue(ME, { kind: 'update', id: 2, input: body('b') })
    await flushQueue(ME, deps)
    expect(sent).toEqual([
      [1, 'a', T0],
      [2, 'b', undefined],
    ])
    // A base-less update stays base-less: no stamp is invented for it.
    expect(latestBase(2, undefined)).toBeUndefined()
  })

  it('a server clock stepping back cannot hang the lookup', () => {
    rememberStamp(1, T0, T1)
    rememberStamp(1, T1, T0)
    expect([T0, T1]).toContain(latestBase(1, T0))
  })

  it('after an upload, the next op of the same recipe takes the updatedAt of the answer', async () => {
    await cacheRecipe(ME, stamped(1, 'a', T0))
    await enqueue(ME, { kind: 'update', id: 1, input: body('a'), base: T0 })
    const release = holdNextUpdate()
    const run = flushQueue(ME, deps)
    await vi.waitFor(() => expect(deps.updateRecipe).toHaveBeenCalled())
    // Appended behind the op on the wire, built on the same base.
    await enqueue(ME, { kind: 'update', id: 1, input: body('b'), base: T0 })
    release()
    await run
    expect(sent).toEqual([
      [1, 'a', T0],
      [1, 'b', T1],
    ])
    expect(queueConflicts()).toEqual([])
    expect((await readCachedRecipe(ME, 1))?.updatedAt).toBe(T2)
  })

  it('the rebased op is stored, and the cached copy gets the server stamp while edits still wait', async () => {
    await cacheRecipe(ME, stamped(1, 'a', T0))
    await enqueue(ME, { kind: 'update', id: 1, input: body('a'), base: T0 })
    const release = holdNextUpdate()
    const run = flushQueue(ME, deps)
    await vi.waitFor(() => expect(deps.updateRecipe).toHaveBeenCalled())
    await enqueue(ME, { kind: 'update', id: 1, input: body('b'), base: T0 })
    // The second upload fails at the network level: op b stays.
    vi.mocked(deps.updateRecipe).mockRejectedValueOnce(new NetworkError(new TypeError('offline')))
    release()
    await run
    expect((await readCachedRecipe(ME, 1))?.updatedAt).toBe(T1)
    expect((await readCachedRecipe(ME, 1))?.name).toBe('a')

    resetQueueState() // a reload: the queue comes back from the store
    await ensureQueueLoaded(ME)
    await flushQueue(ME, deps)
    expect(sent[sent.length - 1]).toEqual([1, 'b', T1])
  })

  it('an edit after an offline create gets the stamp of the create', async () => {
    await enqueue(ME, { kind: 'create', tempId: -1, input: body('neu') })
    let release!: () => void
    vi.mocked(deps.createRecipe).mockImplementationOnce(async (input) => {
      await new Promise<void>((r) => {
        release = r
      })
      return stamped(42, input.name, stamps.shift()!)
    })
    const run = flushQueue(ME, deps)
    await vi.waitFor(() => expect(deps.createRecipe).toHaveBeenCalled())
    await enqueue(ME, { kind: 'update', id: -1, input: body('während') })
    release()
    await run
    expect(sent).toEqual([[42, 'während', T1]])
  })

  it('an editor still holding an old stamp sends the one of our own later save', async () => {
    await enqueue(ME, { kind: 'update', id: 1, input: body('a'), base: T0 })
    await flushQueue(ME, deps)
    expect(latestBase(1, T0)).toBe(T1)
    rememberStamp(1, T1, T2)
    expect(latestBase(1, T0)).toBe(T2)
    expect(latestBase(1, undefined)).toBeUndefined()
    expect(latestBase(2, T0)).toBe(T0)

    // Resolved in the queue step: queued with the old stamp, sent with the newest.
    await enqueue(ME, { kind: 'update', id: 1, input: body('b'), base: T0 })
    stamps = ['2026-12-16T10:07:00.000Z']
    await flushQueue(ME, deps)
    expect(sent[sent.length - 1]).toEqual([1, 'b', T2])
    resetQueueState()
    expect(latestBase(1, T0)).toBe(T0)
  })

  it('a stale edit becomes one conflict entry with the newest edit, and the queue goes on', async () => {
    await writeCatalog(ME, 'ingredients', [])
    await cacheRecipe(ME, stamped(1, 'Linsensuppe', T0))
    await enqueue(ME, { kind: 'update', id: 1, input: body('Linsensuppe scharf'), base: T0 })
    vi.mocked(deps.updateRecipe).mockImplementationOnce(async () => {
      // Edited on, behind the op on the wire.
      await enqueue(ME, { kind: 'update', id: 1, input: body('Linsensuppe sehr scharf'), base: T0 })
      throw stale()
    })
    await enqueue(ME, { kind: 'delete', id: 2 })
    const events: unknown[] = []
    onTestFinished(onQueueEvent((e) => events.push(e)))

    await flushQueue(ME, deps)
    expect(deps.deleteRecipe).toHaveBeenCalledWith(2)
    expect(deps.updateRecipe).toHaveBeenCalledTimes(1)
    expect(queueState()).toEqual({ pending: 0, failed: null })
    expect(queueConflicts()).toEqual([
      expect.objectContaining({
        recipeId: 1,
        name: 'Linsensuppe sehr scharf',
        message: STALE_RECIPE_TEXT,
        status: 409,
      }),
    ])
    expect(events.filter((e) => (e as { type: string }).type === 'conflict')).toHaveLength(1)
    expect(await readCachedRecipe(ME, 1)).toBeUndefined()
  })

  it('a stale live save is recorded as an entry and announced, the queue untouched', async () => {
    await cacheRecipe(ME, stamped(1, 'Linsensuppe', T0))
    await enqueue(ME, { kind: 'delete', id: 2 })
    const events: unknown[] = []
    onTestFinished(onQueueEvent((e) => events.push(e)))

    await recordConflict(ME, { kind: 'update', id: 1, input: body('Linsensuppe scharf') }, stale(), 409)
    expect(queueConflicts()).toEqual([
      expect.objectContaining({ recipeId: 1, name: 'Linsensuppe scharf', message: STALE_RECIPE_TEXT, status: 409 }),
    ])
    expect(events).toEqual([expect.objectContaining({ type: 'conflict', kind: 'update' })])
    expect(queueState().pending).toBe(1)
    expect(await readCachedRecipe(ME, 1)).toBeUndefined()
    // Kept across a reload.
    resetQueueState()
    await ensureQueueLoaded(ME)
    expect(queueConflicts()).toHaveLength(1)
  })
})
