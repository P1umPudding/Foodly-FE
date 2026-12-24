import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '../http'
import { applyQuery } from '../../list/query'
import type { PaginatedRecipes, Recipe, RecipeSearchQuery } from '../protocol'
import { cacheRecipe, isRecipePinned, listCachedRecipes, readCachedRecipe, readCatalog } from './cache'
import { offlineEntries, offlinePut } from './db'
import { clearOfflineStore } from './db'
import { saveOfflineSettings, DEFAULT_OFFLINE_SETTINGS } from './settings'
import { canSync, readSyncedAt, syncOffline } from './sync'

const ME = 3
const recipe = (id: number, name: string) => ({ id, name, mainImage: null, images: [] }) as unknown as Recipe
let connection: string | undefined

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  connection = 'wifi'
  Object.defineProperty(navigator, 'connection', { get: () => ({ type: connection }), configurable: true })
  saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true, images: 'off' })
})

afterEach(() => vi.restoreAllMocks())

describe('canSync', () => {
  it('needs offline mode, network, the foreground and an allowed connection', async () => {
    expect(await canSync()).toBe(true)
    connection = 'cellular'
    expect(await canSync()).toBe(false)
    saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true, download: 'mobile' })
    expect(await canSync()).toBe(true)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    expect(await canSync()).toBe(false)
    vi.restoreAllMocks()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await canSync()).toBe(false)
    vi.restoreAllMocks()
    saveOfflineSettings(DEFAULT_OFFLINE_SETTINGS)
    expect(await canSync()).toBe(false)
  })
})

describe('syncOffline', () => {
  it('refreshes cached recipes and catalogs, keeps a copy that fails', async () => {
    await cacheRecipe(ME, recipe(1, 'alt'), { opened: true })
    await cacheRecipe(ME, recipe(2, 'bleibt'), { opened: true })
    const getRecipe = vi.fn(async (id: number) => {
      if (id === 2) throw new Error('weg')
      return recipe(id, 'neu')
    })

    expect(await syncOffline(ME, { getRecipe, catalogs: { tags: async () => ({ value: ['t'], etag: null }) } })).toBe(
      'done',
    )
    expect((await readCachedRecipe(ME, 1))?.name).toBe('neu')
    expect((await readCachedRecipe(ME, 2))?.name).toBe('bleibt')
    expect(await readCatalog(ME, 'tags')).toEqual(['t'])
    expect(await readSyncedAt(ME)).toBeTypeOf('number')
  })

  it('drops a copy the server no longer hands out, pinned or not, but keeps it on other errors (#392)', async () => {
    for (const id of [1, 2, 3, 4]) await cacheRecipe(ME, recipe(id, `R${id}`), { opened: true, pinned: id === 2 })
    const errors: Record<number, Error> = {
      1: new ApiError('nicht gefunden', 404),
      2: new ApiError('kein Zugriff', 403),
      3: new ApiError('Serverfehler', 500),
      4: new NetworkError('offline'),
    }
    const getRecipe = vi.fn(async (id: number): Promise<Recipe> => {
      throw errors[id]
    })

    expect(await syncOffline(ME, { getRecipe, catalogs: {} })).toBe('done')
    expect(await readCachedRecipe(ME, 1)).toBeUndefined()
    expect(await readCachedRecipe(ME, 2)).toBeUndefined()
    expect((await readCachedRecipe(ME, 3))?.name).toBe('R3')
    expect((await readCachedRecipe(ME, 4))?.name).toBe('R4')
  })

  it('skips on a disallowed connection', async () => {
    connection = 'cellular'
    const getRecipe = vi.fn()
    expect(await syncOffline(ME, { getRecipe, catalogs: {} })).toBe('skipped')
    expect(getRecipe).not.toHaveBeenCalled()
  })

  it('runs one pass for concurrent calls', async () => {
    await cacheRecipe(ME, recipe(1, 'alt'), { opened: true })
    const getRecipe = vi.fn(async (id: number) => recipe(id, 'neu'))
    const upload = vi.fn(async () => true)
    const results = await Promise.all([
      syncOffline(ME, { getRecipe, catalogs: {}, upload }),
      syncOffline(ME, { getRecipe, catalogs: {}, upload }),
    ])
    expect(results).toEqual(['done', 'done'])
    expect(getRecipe).toHaveBeenCalledOnce()
  })
})

describe('filling free places (#556)', () => {
  const OTHER = 9
  const serverRecipe = (id: number, owner: number, createdAt: string, role: 'editors' | 'viewers' | null = null) =>
    ({
      id,
      name: `S${id}`,
      owner,
      editors: role === 'editors' ? [ME] : [],
      viewers: role === 'viewers' ? [ME] : [],
      createdAt,
      updatedAt: createdAt,
      mainImage: null,
      images: [],
      sections: [],
      tags: [],
    }) as unknown as Recipe
  // 3 own and 2 shared (one as editor, one as viewer), plus one the user can't see.
  const server = [
    serverRecipe(1, ME, '2026-01-01T00:00:00Z'),
    serverRecipe(2, ME, '2026-03-01T00:00:00Z'),
    serverRecipe(3, ME, '2026-02-01T00:00:00Z'),
    serverRecipe(4, OTHER, '2026-05-01T00:00:00Z', 'editors'),
    serverRecipe(5, OTHER, '2026-04-01T00:00:00Z', 'viewers'),
    serverRecipe(6, OTHER, '2026-06-01T00:00:00Z'),
  ]
  const byId = new Map(server.map((r) => [r.id, r]))
  const getRecipe = vi.fn(async (id: number) => byId.get(id)!)
  // Two per page, so the fill has to follow the cursor.
  const searchRecipes = vi.fn(async (query: RecipeSearchQuery, page: number): Promise<PaginatedRecipes> => {
    const all = applyQuery(server, query, ME)
    return { items: all.slice((page - 1) * 2, page * 2), cursor: page * 2 < all.length ? page + 1 : null }
  })
  const sync = () => syncOffline(ME, { getRecipe, searchRecipes, catalogs: {} })
  const cachedIds = async () => (await listCachedRecipes(ME)).map((r) => r.id).sort((a, b) => a - b)
  const setMax = (maxRecipes: number | null, limitMb = 1000) =>
    saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true, images: 'off', maxRecipes, limitMb })

  beforeEach(() => {
    getRecipe.mockClear()
    searchRecipes.mockClear()
  })

  it('loads every recipe the user may see when none was opened', async () => {
    expect(await sync()).toBe('done')
    expect(await cachedIds()).toEqual([1, 2, 3, 4, 5])
    const entries = await offlineEntries<{ lastOpened: number }>('recipes')
    expect(entries.every((e) => e.value.lastOpened === 0)).toBe(true)
  })

  it('fills only the free places, own first, then shared, newest first', async () => {
    setMax(10)
    for (let id = 101; id <= 107; id++) await cacheRecipe(ME, recipe(id, `R${id}`), { opened: true })
    await sync()
    // 7 opened + 3 filled: own 2 (newest), 3, 1.
    expect(await cachedIds()).toEqual([1, 2, 3, 101, 102, 103, 104, 105, 106, 107])
    expect(getRecipe.mock.calls.map(([id]) => id)).toEqual(expect.arrayContaining([2, 3, 1]))

    setMax(25)
    await sync()
    expect(await cachedIds()).toEqual([1, 2, 3, 4, 5, 101, 102, 103, 104, 105, 106, 107])
  })

  it('does not count pins against the number', async () => {
    setMax(10)
    await cacheRecipe(ME, recipe(201, 'Pin'), { opened: true, pinned: true })
    for (let id = 101; id <= 109; id++) await cacheRecipe(ME, recipe(id, `R${id}`), { opened: true })
    await sync()
    // 9 opened unpinned + 1 fill (the newest own one); the pin is extra.
    expect(await cachedIds()).toEqual([2, 101, 102, 103, 104, 105, 106, 107, 108, 109, 201])
    expect(await isRecipePinned(ME, 201)).toBe(true)
  })

  it('evicts filled recipes before opened ones when the count drops', async () => {
    setMax(10)
    for (let id = 101; id <= 105; id++) await cacheRecipe(ME, recipe(id, `R${id}`), { opened: true })
    await sync()
    expect(await cachedIds()).toEqual([1, 2, 3, 4, 5, 101, 102, 103, 104, 105])

    await cacheRecipe(ME, recipe(106, 'neu'), { opened: true })
    await sync()
    const ids = await cachedIds()
    expect(ids).toHaveLength(10)
    expect(ids.filter((id) => id > 100)).toEqual([101, 102, 103, 104, 105, 106])
    expect(ids.filter((id) => id < 100)).toHaveLength(4)
  })

  it('stops at the storage limit, which wins over the count, and does not fetch the misfit again', async () => {
    // A pin takes all but 0.5 MB of the 200 MB limit; each server recipe weighs about 0.2 MB.
    setMax(null, 200)
    await offlinePut('recipes', `${ME}:999`, {
      userId: ME,
      recipe: recipe(999, 'Pin'),
      lastOpened: 1,
      pinned: true,
      bytes: 199_500_000,
    })
    const heavy = (r: Recipe) => ({ ...r, notes: ['x'.repeat(200_000)] }) as Recipe
    getRecipe.mockImplementation(async (id: number) => {
      if (!byId.has(id)) throw new Error('Serverfehler')
      return heavy(byId.get(id)!)
    })
    const fetched = () => getRecipe.mock.calls.map(([id]) => id).filter((id) => id !== 999)
    try {
      await sync()
      // 2 and 3 (newest own first) fit; 1 crosses the limit and is dropped at once.
      expect(fetched()).toEqual([2, 3, 1])
      expect(await cachedIds()).toEqual([2, 3, 999])

      getRecipe.mockClear()
      await sync()
      // Only the refresh of the cached ones; 1 is not fetched again.
      expect(fetched()).toEqual([2, 3])
      expect(await cachedIds()).toEqual([2, 3, 999])
    } finally {
      getRecipe.mockImplementation(async (id: number) => byId.get(id)!)
    }
  })

  it('does not bring back a recipe deleted offline while the fill runs', async () => {
    const queue = await import('./queue')
    const spy = vi.spyOn(queue, 'hasPendingOps').mockImplementation((ids) => ids.includes(2))
    await sync()
    expect(await cachedIds()).toEqual([1, 3, 4, 5])
    spy.mockRestore()
  })

  it('keeps what was filled when the search fails, and skips a recipe that fails', async () => {
    getRecipe.mockImplementationOnce(async () => {
      throw new Error('weg')
    })
    searchRecipes.mockImplementationOnce(async (query, page) => {
      const all = applyQuery(server, query, ME)
      return { items: all.slice(0, 2), cursor: page + 1 }
    })
    searchRecipes.mockImplementationOnce(async () => {
      throw new Error('500')
    })
    expect(await sync()).toBe('done')
    // Own page 1 is [2, 3]; 2 failed, 3 was filled; then the search failed and the fill ended.
    expect(await cachedIds()).toEqual([3])
  })
})
