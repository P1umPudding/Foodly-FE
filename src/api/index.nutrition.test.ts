// Imported nutrition (#358): saved once after Anlegen, read back with the recipe. Mock mode stores it on the mock
// recipe, REST mode in the stub storage (the backend doesn't take the field yet).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, seedSession } from '../test/auth'
import type { Nutrition } from './protocol'

const NUTRITION: Nutrition = { kcal: 650, fat: 28, carbs: 70.5, protein: 27, salt: 2 }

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

describe('saveImportedNutrition, mock mode', () => {
  beforeEach(async () => {
    await loadApi(true)
    await api.bootstrap()
  })

  it('stores the values on the recipe, and an autosave keeps them', async () => {
    const created = await api.foodly.createRecipe({
      name: 'Import',
      tags: [],
      source: 'https://example.org/r',
      time: null,
      workMinutes: null,
      overallMinutes: null,
      sizeNumber: 4,
      sizeText: null,
      notes: [],
      mainImage: null,
      images: [],
      sections: [],
    })
    await expect(api.foodly.saveImportedNutrition(created.id, NUTRITION)).resolves.toBe('saved')
    expect((await api.foodly.getRecipe(created.id)).nutrition).toEqual(NUTRITION)

    await api.foodly.updateRecipe(created.id, {
      ...created,
      name: 'Import 2',
      mainImage: null,
      images: [],
      sections: [],
    })
    expect((await api.foodly.getRecipe(created.id)).nutrition).toEqual(NUTRITION)
  }, 10_000)

  it('skips a recipe that only has a temp id (created offline)', async () => {
    await expect(api.foodly.saveImportedNutrition(-3, NUTRITION)).resolves.toBe('skipped')
  })
})

describe('saveImportedNutrition, REST mode (stub)', () => {
  beforeEach(async () => {
    await loadApi(false)
    seedSession()
  })

  const recipeFromServer = (nutrition?: Nutrition | null) => ({
    id: 7,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'R7',
    tags: [],
    source: null,
    rating: [],
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: 2,
    sizeText: null,
    notes: [],
    mainImage: null,
    images: [],
    sections: [],
    ...(nutrition === undefined ? {} : { nutrition }),
  })

  it('merges the stored values into the recipe the server sends without them', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(jsonResponse(200, recipeFromServer())))
    await expect(api.foodly.saveImportedNutrition(7, NUTRITION)).resolves.toBe('saved')
    expect(JSON.parse(localStorage.getItem('foodly.stub.nutrition')!)).toEqual({ 7: NUTRITION })
    expect((await api.foodly.getRecipe(7)).nutrition).toEqual(NUTRITION)
  })

  it('prefers values the server sends itself', async () => {
    const fromServer = { kcal: 1, fat: 1, carbs: 1, protein: 1 }
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(jsonResponse(200, recipeFromServer(fromServer))),
    )
    await api.foodly.saveImportedNutrition(7, NUTRITION)
    expect((await api.foodly.getRecipe(7)).nutrition).toEqual(fromServer)
  })

  it('ignores broken stored data', async () => {
    localStorage.setItem('foodly.stub.nutrition', JSON.stringify({ 7: { kcal: 'viel' } }))
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(jsonResponse(200, recipeFromServer())))
    expect((await api.foodly.getRecipe(7)).nutrition).toBeUndefined()
  })
})
