// Imported nutrition (#358, #476): sent once in the create body, read back with the recipe. A later save leaves the
// field out, which keeps the stored value (backend and mock alike). Nothing is kept in the browser any more.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, seedSession } from '../test/auth'
import type { CreateRecipe, Nutrition } from './protocol'

const NUTRITION: Nutrition = { kcal: 650, fat: 28, carbs: 70.5, protein: 27, salt: 2 }

const input = (extra: Partial<CreateRecipe> = {}): CreateRecipe => ({
  name: 'Import',
  tags: [],
  source: 'https://example.org/r',
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: 4,
  sizeText: null,
  sizeNote: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [],
  ...extra,
})

let api: typeof import('./index')

async function loadApi(mock: boolean) {
  vi.stubEnv('VITE_MOCK', mock ? '1' : '')
  vi.resetModules()
  api = await import('./index')
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  localStorage.clear()
})

describe('nutrition, mock mode', () => {
  beforeEach(async () => {
    await loadApi(true)
    await api.bootstrap()
  })

  it('stores the values from the create, an autosave keeps them, null clears them', async () => {
    const created = await api.foodly.createRecipe(input({ nutrition: NUTRITION }))
    expect((await api.foodly.getRecipe(created.id)).nutrition).toEqual(NUTRITION)

    await api.foodly.updateRecipe(created.id, input({ name: 'Import 2' }))
    expect((await api.foodly.getRecipe(created.id)).nutrition).toEqual(NUTRITION)

    await api.foodly.updateRecipe(created.id, input({ nutrition: null }))
    expect((await api.foodly.getRecipe(created.id)).nutrition).toBeNull()
  }, 10_000)
})

describe('nutrition, REST mode', () => {
  beforeEach(async () => {
    await loadApi(false)
    seedSession()
  })

  const recipeFromServer = (nutrition: Nutrition | null) => ({
    id: 7,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'Import',
    tags: [],
    source: null,
    rating: [],
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: 4,
    sizeText: null,
    notes: [],
    mainImage: null,
    images: [],
    sections: [],
    nutrition,
  })

  it('sends the values in the POST body and stores nothing in the browser', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(jsonResponse(200, recipeFromServer(NUTRITION))))
    const created = await api.foodly.createRecipe(input({ nutrition: NUTRITION }))

    const [url, init] = fetchSpy.mock.calls[0]
    expect(String(url)).toMatch(/\/recipes$/)
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body)).nutrition).toEqual(NUTRITION)
    expect(created.nutrition).toEqual(NUTRITION)
    expect(localStorage.getItem('foodly.stub.nutrition')).toBeNull()
  })

  it('leaves the field out of an autosave PUT', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(jsonResponse(200, recipeFromServer(NUTRITION))))
    const saved = await api.foodly.updateRecipe(7, input())

    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).not.toHaveProperty('nutrition')
    expect(saved.nutrition).toEqual(NUTRITION)
  })

  it('shows what the server sends, ignoring old stub data', async () => {
    localStorage.setItem('foodly.stub.nutrition', JSON.stringify({ 7: NUTRITION }))
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(jsonResponse(200, recipeFromServer(null))))
    expect((await api.foodly.getRecipe(7)).nutrition).toBeNull()
  })
})
