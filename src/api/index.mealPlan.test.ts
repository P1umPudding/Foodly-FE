import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from './index'
import { jsonResponse, seedSession } from '../test/auth'
import type { MealPlanEntry, MealSlot } from './protocol'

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

const callsOf = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map(([url, init]) => {
    const req = init as RequestInit | undefined
    return [req?.method ?? 'GET', String(url), req?.body ? JSON.parse(String(req.body)) : null]
  })

const entry: MealPlanEntry = {
  id: 7,
  groupId: null,
  date: '2026-12-16',
  slotId: 3,
  meal: 'dinner',
  position: 0,
  servings: 4,
  text: null,
  createdBy: 1,
  recipe: { id: 3, name: 'Pfannkuchen', mainImage: null },
}

describe('REST calls (Backend #658)', () => {
  it('sends list, create, update, remove and copy as the spec says', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
      if (init?.method === 'DELETE') return Promise.resolve(jsonResponse(204))
      if (String(url).includes('/meal-plan?')) return Promise.resolve(jsonResponse(200, { data: [entry] }))
      if (String(url).endsWith('/copy')) return Promise.resolve(jsonResponse(200, { data: [entry], skipped: 1 }))
      return Promise.resolve(jsonResponse(init?.method === 'POST' ? 201 : 200, entry))
    })
    await expect(foodly.mealPlan.list({ from: '2026-12-14', to: '2026-12-20' })).resolves.toEqual([entry])
    await expect(foodly.mealPlan.create({ date: '2026-12-16', slotId: 3, recipeId: 3, servings: 4 })).resolves.toEqual(
      entry,
    )
    await foodly.mealPlan.create({ groupId: 2, date: '2026-12-17', slotId: 2, text: 'Reste' })
    await foodly.mealPlan.update(7, { date: '2026-12-18', slotId: 2, servings: null })
    await foodly.mealPlan.remove(7)
    await expect(
      foodly.mealPlan.copy({ groupId: 2, from: '2026-12-14', to: '2026-12-20', targetFrom: '2026-12-21' }),
    ).resolves.toEqual({ data: [entry], skipped: 1 })

    expect(callsOf(fetchSpy)).toEqual([
      ['GET', '/api/v1/meal-plan?from=2026-12-14&to=2026-12-20', null],
      ['POST', '/api/v1/meal-plan/entries', { date: '2026-12-16', slotId: 3, recipeId: 3, servings: 4 }],
      ['POST', '/api/v1/meal-plan/entries', { groupId: 2, date: '2026-12-17', slotId: 2, text: 'Reste' }],
      ['PATCH', '/api/v1/meal-plan/entries/7', { date: '2026-12-18', slotId: 2, servings: null }],
      ['DELETE', '/api/v1/meal-plan/entries/7', null],
      [
        'POST',
        '/api/v1/meal-plan/copy',
        { groupId: 2, from: '2026-12-14', to: '2026-12-20', targetFrom: '2026-12-21' },
      ],
    ])
  })

  it('sends the slot calls and a copy into another plan', async () => {
    const slot: MealSlot = {
      id: 4,
      groupId: 2,
      name: 'Snack',
      icon: 'lucide:cookie',
      color: '#ec4899',
      position: 3,
      time: '15:00',
      defaultServings: null,
      entryCount: 2,
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
      if (init?.method === 'DELETE') return Promise.resolve(jsonResponse(204))
      if (String(url).endsWith('/copy')) return Promise.resolve(jsonResponse(200, { data: [], skipped: 0 }))
      if (!init?.method || init.method === 'GET' || init.method === 'PUT')
        return Promise.resolve(jsonResponse(200, { data: [slot] }))
      return Promise.resolve(jsonResponse(init.method === 'POST' ? 201 : 200, slot))
    })
    const { slots } = foodly.mealPlan
    const input = { groupId: 2, name: 'Snack', icon: 'lucide:cookie', color: '#ec4899', time: '15:00' }
    await expect(slots.list()).resolves.toEqual([slot])
    await expect(slots.create(input)).resolves.toEqual(slot)
    await expect(slots.update(4, { time: null })).resolves.toEqual(slot)
    await expect(slots.reorder(2, [4, 3])).resolves.toEqual([slot])
    await slots.reorder(null, [2, 1])
    await slots.remove(4)
    await slots.remove(4, { moveTo: 3 })
    await slots.remove(4, { entries: 'delete' })
    const copy = {
      from: '2026-12-14',
      to: '2026-12-20',
      targetFrom: '2026-12-21',
      target: { groupId: null },
      assignments: [{ entryId: 7, date: '2026-12-22', slotId: null }],
    }
    await foodly.mealPlan.copy({ groupId: 2, ...copy })

    expect(callsOf(fetchSpy)).toEqual([
      ['GET', '/api/v1/meal-plan/slots', null],
      ['POST', '/api/v1/meal-plan/slots', input],
      ['PATCH', '/api/v1/meal-plan/slots/4', { time: null }],
      ['PUT', '/api/v1/meal-plan/slots/order', { groupId: 2, ids: [4, 3] }],
      ['PUT', '/api/v1/meal-plan/slots/order', { ids: [2, 1] }],
      ['DELETE', '/api/v1/meal-plan/slots/4', null],
      ['DELETE', '/api/v1/meal-plan/slots/4?moveTo=3', null],
      ['DELETE', '/api/v1/meal-plan/slots/4?entries=delete', null],
      ['POST', '/api/v1/meal-plan/copy', { groupId: 2, ...copy }],
    ])
  })

  it('throws the server’s error code', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(422, { error: { code: 'RECIPE_NOT_VISIBLE_TO_GROUP', message: 'not visible' } }),
    )
    await expect(
      foodly.mealPlan.create({ groupId: 2, date: '2026-12-16', slotId: 3, recipeId: 3 }),
    ).rejects.toMatchObject({ status: 422, code: 'RECIPE_NOT_VISIBLE_TO_GROUP' })
  })
})
