// Offline reading through `foodly.*` (O2). Each load() is a fresh module graph, like a reload.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { jsonResponse, seedSession } from '../test/auth'
import { clearOfflineStore, offlineGet, offlineKeys } from './offline/db'

const ME = 1

function recipe(id: number, name = `R${id}`) {
  return {
    id,
    owner: ME,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name,
    tags: [],
    source: null,
    rating: [],
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: null,
    sizeText: null,
    mainImage: null,
    images: [],
    sections: [],
    notes: [],
  }
}

let fetchSpy: MockInstance<typeof fetch>
let online = true

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  seedSession({ userId: ME })
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (/\/recipes\/\d+\/ratings\/me$/.test(url)) return jsonResponse(200, { user: ME, rating: 4 })
    const match = url.match(/\/recipes\/(\d+)$/)
    if (match) return jsonResponse(200, recipe(Number(match[1])))
    if (url.endsWith('/users/me')) return jsonResponse(200, { id: ME, name: 'Me', profilePicture: null })
    if (url.endsWith('/tags?sort=usage'))
      return jsonResponse(200, { data: [{ id: 'veg', name: 'vegetarisch', svg: null }] })
    throw new Error(`unexpected fetch ${url}`)
  })
})

// Every instance load() made: their background writes must land before the next test empties the store (#442).
// Settled before the mocks are restored, so those writes still see this test's fetch and network state. A hook
// timeout here means a background write never finished.
const loaded: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(loaded.splice(0).map((settle) => settle()))
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function load(mode: '' | '1' = '') {
  vi.stubEnv('VITE_MOCK', mode)
  vi.resetModules()
  const api = await import('./index')
  loaded.push(api.settleOfflineWrites)
  if (mode === '1') await api.bootstrap()
  return api.foodly
}

const enableOffline = () => localStorage.setItem('foodly.offline.settings', JSON.stringify({ enabled: true }))

describe('offline reading (REST)', () => {
  it('rating a cached recipe keeps its place in the recently opened order (#364)', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)
    const before = await offlineGet<{ lastOpened: number }>('recipes', `${ME}:5`)
    await new Promise((resolve) => setTimeout(resolve, 5))

    await foodly.setMyRating(5, 4)
    await foodly.clearMyRating(5)
    const after = await offlineGet<{ lastOpened: number }>('recipes', `${ME}:5`)
    expect(after?.lastOpened).toBe(before?.lastOpened)
    // The refetch still refreshed the copy; it just wasn't a visit.
    expect(fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/recipes/5'))).toHaveLength(3)
  })

  it('the refetch after rating an uncached recipe adds no offline copy', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.me()
    await foodly.setMyRating(7, 3)
    expect(await offlineKeys('recipes')).not.toContain(`${ME}:7`)
  })

  it('the export neither answers from the cache nor counts as opening (#646)', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipeForExport(6)
    expect(await offlineKeys('recipes')).not.toContain(`${ME}:6`)

    await foodly.getRecipe(5)
    fetchSpy.mockRejectedValue(new TypeError('failed'))
    await expect(foodly.getRecipeForExport(5)).rejects.toMatchObject({ name: 'NetworkError' })
    await expect(foodly.listRecipesForExport()).rejects.toMatchObject({ name: 'NetworkError' })
  })

  it('an opened recipe opens again without network', async () => {
    enableOffline()
    const foodly = await load()
    expect((await foodly.getRecipe(5)).name).toBe('R5')

    online = false
    fetchSpy.mockClear()
    expect((await foodly.getRecipe(5)).name).toBe('R5')
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(foodly.offline.isOffline()).toBe(true)
    await expect(foodly.getRecipe(6)).rejects.toThrow('Offline nicht verfügbar')
  })

  it('falls back when the request fails at the network level, not on HTTP errors', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)

    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'))
    expect((await foodly.getRecipe(5)).name).toBe('R5')
    expect(foodly.offline.isOffline()).toBe(true)

    fetchSpy.mockResolvedValue(jsonResponse(500, { error: { message: 'kaputt' } }))
    await expect(foodly.getRecipe(5)).rejects.toThrow('kaputt')
  })

  it('the list shows only cached recipes offline', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(2)
    await foodly.getRecipe(1)

    online = false
    const page = await foodly.searchRecipes({ sort: { field: 'name', order: 'asc' } }, 1)
    expect(page.items.map((r) => r.id)).toEqual([1, 2])
    expect(page.cursor).toBeNull()
  })

  it('serves me and the tags from the cache offline', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.me()
    await foodly.listTags()

    online = false
    expect((await foodly.me()).name).toBe('Me')
    expect((await foodly.listTags()).map((t) => t.id)).toEqual(['veg'])
  })

  it('caches nothing while offline mode is off', async () => {
    const foodly = await load()
    await foodly.getRecipe(5)
    online = false
    enableOffline()
    await expect(foodly.getRecipe(5)).rejects.toThrow('Offline nicht verfügbar')
  })

  it('a pin survives reloads and keeps a recipe that was opened before offline mode', async () => {
    const foodly = await load()
    const r = await foodly.getRecipe(9)
    enableOffline()
    await foodly.offline.setPinned(r, true)

    const reloaded = await load()
    expect(await reloaded.offline.isPinned(9)).toBe(true)
    online = false
    expect((await reloaded.getRecipe(9)).id).toBe(9)
  })
})

describe('offline reading (mock)', () => {
  it('an opened mock recipe opens again offline', async () => {
    enableOffline()
    const foodly = await load('1')
    const first = await foodly.getRecipe(1)
    online = false
    expect((await foodly.getRecipe(1)).name).toBe(first.name)
  })
})

describe('offline cache per user', () => {
  it('is emptied when another user signs in after the session ended', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)

    // A's session ends without a sign-out (expiry); B's session is there on the next start.
    seedSession({ userId: 2 })
    const next = await load()
    online = false
    // Let the claim on the write chain run first.
    await next.offline.isPinned(5)
    seedSession({ userId: ME })
    const back = await load()
    await back.offline.isPinned(5)
    await expect(back.getRecipe(5)).rejects.toThrow('Offline nicht verfügbar')
  })

  it('keeps the copy for the same user across a reload', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)
    const reloaded = await load()
    await reloaded.offline.isPinned(5)
    online = false
    expect((await reloaded.getRecipe(5)).id).toBe(5)
  })

  it('is emptied on sign-out', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)
    fetchSpy.mockResolvedValue(jsonResponse(204))
    await foodly.auth.signOut()
    // The clear runs in the background of the sign-out.
    await vi.waitFor(async () => expect(await offlineKeys('recipes')).toEqual([]))
    seedSession({ userId: ME })
    const again = await load()
    await again.offline.isPinned(5)
    online = false
    await expect(again.getRecipe(5)).rejects.toThrow('Offline nicht verfügbar')
  })
})

describe('without an offline store', () => {
  it('reports nothing pinned and no sync instead of rejecting', async () => {
    vi.stubGlobal('indexedDB', undefined)
    try {
      const foodly = await load()
      await expect(foodly.offline.isPinned(5)).resolves.toBe(false)
      await expect(foodly.offline.syncedAt()).resolves.toBeUndefined()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
