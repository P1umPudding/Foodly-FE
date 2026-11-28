// Offline reading through `foodly.*` (O2). Each load() is a fresh module graph, like a reload.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { jsonResponse, seedSession } from '../test/auth'
import { clearOfflineStore } from './offline/db'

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
    const match = url.match(/\/recipes\/(\d+)$/)
    if (match) return jsonResponse(200, recipe(Number(match[1])))
    if (url.endsWith('/users/me')) return jsonResponse(200, { id: ME, name: 'Me', profilePicture: null })
    if (url.endsWith('/tags')) return jsonResponse(200, { data: [{ id: 'veg', name: 'vegetarisch', svg: null }] })
    throw new Error(`unexpected fetch ${url}`)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function load(mode: '' | '1' = '') {
  vi.stubEnv('VITE_MOCK', mode)
  vi.resetModules()
  const api = await import('./index')
  if (mode === '1') await api.bootstrap()
  return api.foodly
}

const enableOffline = () => localStorage.setItem('foodly.offline.settings', JSON.stringify({ enabled: true }))

describe('offline reading (REST)', () => {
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
