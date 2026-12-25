import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from './index'
import { SHOPPING_UNCHANGED } from './shopping'
import { jsonResponse, seedSession } from '../test/auth'
import type { ShoppingList, ShoppingListSummary } from './protocol'

// The mode is read when the modules load, so pin REST before the imports run.
vi.hoisted(() => vi.stubEnv('VITE_MOCK', ''))
afterAll(() => vi.unstubAllEnvs())

beforeEach(() => {
  seedSession()
})
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

const updatedAt = '2026-12-16T18:00:00+00:00'
const list: ShoppingList = { id: 3, groupId: 4, name: 'Wocheneinkauf', version: 17, createdBy: 2, updatedAt, items: [] }
const summary: ShoppingListSummary = {
  id: 3,
  groupId: 4,
  name: 'Wocheneinkauf',
  openCount: 5,
  totalCount: 12,
  version: 17,
  updatedAt,
}

const ifNoneMatch = (init: RequestInit | undefined) =>
  (init?.headers as Record<string, string> | undefined)?.['If-None-Match']

describe('REST calls (Backend #659)', () => {
  it('sends path, method and body of every method as the contract says', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
      if (init?.method === 'DELETE' && !String(url).includes('/recipes/')) return Promise.resolve(jsonResponse(204))
      if (init?.method === 'GET' && String(url).endsWith('/shopping-lists'))
        return Promise.resolve(jsonResponse(200, { data: [summary] }))
      return Promise.resolve(jsonResponse(200, list))
    })
    const items = [{ name: 'Butter', ingredientId: 12, amount: 200, unit: 'g', recipeId: 7, mealPlanEntryId: 12 }]

    await expect(foodly.shopping.lists()).resolves.toEqual([summary])
    await expect(foodly.shopping.create({ name: 'Wocheneinkauf', groupId: 4 })).resolves.toEqual(list)
    await expect(foodly.shopping.rename(3, 'Samstag')).resolves.toEqual(list)
    await expect(foodly.shopping.setCategoryOrder(3, ['obst', 'gemuese'])).resolves.toEqual(list)
    await expect(foodly.shopping.setCategoryOrder(3, null)).resolves.toEqual(list)
    await expect(foodly.shopping.remove(3)).resolves.toBeUndefined()
    await expect(foodly.shopping.get(3)).resolves.toEqual(list)
    await expect(foodly.shopping.addItems(3, items)).resolves.toEqual(list)
    await expect(foodly.shopping.updateItem(3, 41, { checked: true, note: null })).resolves.toEqual(list)
    await expect(foodly.shopping.updateItem(3, 41, { category: null })).resolves.toEqual(list)
    await expect(foodly.shopping.removeItem(3, 41)).resolves.toBeUndefined()
    await expect(foodly.shopping.clearChecked(3)).resolves.toEqual(list)
    await expect(foodly.shopping.removeRecipe(3, 7)).resolves.toEqual(list)

    const calls = fetchSpy.mock.calls.map(([url, init]) => [
      init?.method,
      String(url),
      init?.body ? JSON.parse(init.body as string) : null,
    ])
    expect(calls).toEqual([
      ['GET', '/api/v1/shopping-lists', null],
      ['POST', '/api/v1/shopping-lists', { name: 'Wocheneinkauf', groupId: 4 }],
      ['PUT', '/api/v1/shopping-lists/3', { name: 'Samstag' }],
      ['PUT', '/api/v1/shopping-lists/3/category-order', { order: ['obst', 'gemuese'] }],
      ['PUT', '/api/v1/shopping-lists/3/category-order', { order: null }],
      ['DELETE', '/api/v1/shopping-lists/3', null],
      ['GET', '/api/v1/shopping-lists/3', null],
      ['POST', '/api/v1/shopping-lists/3/items', { items }],
      ['PATCH', '/api/v1/shopping-lists/3/items/41', { checked: true, note: null }],
      ['PATCH', '/api/v1/shopping-lists/3/items/41', { category: null }],
      ['DELETE', '/api/v1/shopping-lists/3/items/41', null],
      ['POST', '/api/v1/shopping-lists/3/clear-checked', null],
      ['DELETE', '/api/v1/shopping-lists/3/recipes/7', null],
    ])
    expect(fetchSpy.mock.calls.every(([, init]) => ifNoneMatch(init) === undefined)).toBe(true)
  })
})

describe('get with a known version', () => {
  it('sends If-None-Match and answers „unchanged“ for 304', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(304))
    await expect(foodly.shopping.get(3, 17)).resolves.toBe(SHOPPING_UNCHANGED)
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe('/api/v1/shopping-lists/3')
    expect(ifNoneMatch(init)).toBe('"17"')
    expect(init?.headers).toHaveProperty('Authorization')
  })

  it('answers the new list for 200', async () => {
    const newer = { ...list, version: 18 }
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, newer))
    await expect(foodly.shopping.get(3, 17)).resolves.toEqual(newer)
  })

  it('still throws the server’s error, e.g. 404 for a deleted list', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'Shopping list not found' } }),
    )
    await expect(foodly.shopping.get(3, 17)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })
})
