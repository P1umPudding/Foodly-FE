import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '../http'
import type { Recipe } from '../protocol'
import { cacheRecipe, readCachedRecipe, readCatalog } from './cache'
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

    expect(await syncOffline(ME, { getRecipe, catalogs: { tags: async () => ['t'] } })).toBe('done')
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
