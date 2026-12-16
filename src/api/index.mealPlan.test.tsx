import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { foodly } from './index'
import { mealPlanRest } from './mealPlan'
import { isStubbed, setStubUser } from './stubs'
import { DemoHint } from '../components/DemoHint'
import { jsonResponse, seedSession } from '../test/auth'
import type { MealPlanEntry } from './protocol'

// The mode is read when the modules load, so pin REST before the imports run.
vi.hoisted(() => vi.stubEnv('VITE_MOCK', ''))
afterAll(() => vi.unstubAllEnvs())

beforeEach(() => {
  seedSession()
})
afterEach(() => {
  vi.restoreAllMocks()
  setStubUser(null)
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
  meal: 'dinner',
  position: 0,
  servings: 4,
  text: null,
  createdBy: 1,
  recipe: { id: 3, name: 'Pfannkuchen', mainImage: null },
}

describe('REST calls (live once Backend #658 lands)', () => {
  it('sends list, create, update, remove and copy as the spec says', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
      if (init?.method === 'DELETE') return Promise.resolve(jsonResponse(204))
      if (String(url).includes('/meal-plan?')) return Promise.resolve(jsonResponse(200, { data: [entry] }))
      if (String(url).endsWith('/copy')) return Promise.resolve(jsonResponse(200, { data: [entry], skipped: 1 }))
      return Promise.resolve(jsonResponse(init?.method === 'POST' ? 201 : 200, entry))
    })
    await expect(mealPlanRest.list({ from: '2026-12-14', to: '2026-12-20' })).resolves.toEqual([entry])
    await expect(
      mealPlanRest.create({ date: '2026-12-16', meal: 'dinner', recipeId: 3, servings: 4 }),
    ).resolves.toEqual(entry)
    await mealPlanRest.create({ groupId: 2, date: '2026-12-17', meal: 'lunch', text: 'Reste' })
    await mealPlanRest.update(7, { date: '2026-12-18', meal: 'lunch', servings: null })
    await mealPlanRest.remove(7)
    await expect(
      mealPlanRest.copy({ groupId: 2, from: '2026-12-14', to: '2026-12-20', targetFrom: '2026-12-21' }),
    ).resolves.toEqual({ data: [entry], skipped: 1 })

    expect(callsOf(fetchSpy)).toEqual([
      ['GET', '/api/v1/meal-plan?from=2026-12-14&to=2026-12-20', null],
      ['POST', '/api/v1/meal-plan/entries', { date: '2026-12-16', meal: 'dinner', recipeId: 3, servings: 4 }],
      ['POST', '/api/v1/meal-plan/entries', { groupId: 2, date: '2026-12-17', meal: 'lunch', text: 'Reste' }],
      ['PATCH', '/api/v1/meal-plan/entries/7', { date: '2026-12-18', meal: 'lunch', servings: null }],
      ['DELETE', '/api/v1/meal-plan/entries/7', null],
      [
        'POST',
        '/api/v1/meal-plan/copy',
        { groupId: 2, from: '2026-12-14', to: '2026-12-20', targetFrom: '2026-12-21' },
      ],
    ])
  })

  it('throws the server’s error code', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(422, { error: { code: 'RECIPE_NOT_VISIBLE_TO_GROUP', message: 'not visible' } }),
    )
    await expect(
      mealPlanRest.create({ groupId: 2, date: '2026-12-16', meal: 'dinner', recipeId: 3 }),
    ).rejects.toMatchObject({ status: 422, code: 'RECIPE_NOT_VISIBLE_TO_GROUP' })
  })
})

describe('REST stub until Backend #658', () => {
  const recipe = { id: 3, name: 'Pfannkuchen', mainImage: { id: 5, hash: 'abc', name: null } }

  it('is registered and shows the Demo hint', () => {
    expect(isStubbed('mealPlan')).toBe(true)
    render(<DemoHint feature="mealPlan" />)
    expect(screen.getByText('Demo: Der Plan wird nur in diesem Browser gespeichert')).toBeTruthy()
  })

  it('stores and reads entries without the backend, sorted and appended per meal', async () => {
    setStubUser(1)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, recipe))

    const dinner = await foodly.mealPlan.create({ date: '2026-12-16', meal: 'dinner', recipeId: 3, servings: 2 })
    const out = await foodly.mealPlan.create({ date: '2026-12-16', meal: 'dinner', text: ' Essen gehen ' })
    const breakfast = await foodly.mealPlan.create({ groupId: 4, date: '2026-12-16', meal: 'breakfast', text: 'Müsli' })
    const later = await foodly.mealPlan.create({ date: '2026-12-21', meal: 'lunch', text: 'Reste' })

    expect(dinner).toMatchObject({ groupId: null, position: 0, servings: 2, text: null, createdBy: 1, recipe })
    expect(out).toMatchObject({ position: 1, text: 'Essen gehen', recipe: null, servings: null })
    expect(breakfast).toMatchObject({ groupId: 4, position: 0 })
    // Only the recipe was read from the server; the meal-plan routes never were.
    expect(callsOf(fetchSpy)).toEqual([['GET', '/api/v1/recipes/3', null]])

    const week = await foodly.mealPlan.list({ from: '2026-12-14', to: '2026-12-20' })
    expect(week.map((e) => e.id)).toEqual([breakfast.id, dinner.id, out.id])
    expect((await foodly.mealPlan.list({ from: '2026-12-21', to: '2026-12-27' })).map((e) => e.id)).toEqual([later.id])
  })

  it('moves, edits, removes and copies like the backend, but never skips', async () => {
    setStubUser(1)
    const first = await foodly.mealPlan.create({ date: '2026-12-14', meal: 'lunch', text: 'Suppe' })
    const second = await foodly.mealPlan.create({ date: '2026-12-15', meal: 'lunch', text: 'Reste' })

    const moved = await foodly.mealPlan.update(second.id, { date: '2026-12-14', text: 'Reste vom Vortag' })
    expect(moved).toMatchObject({ date: '2026-12-14', meal: 'lunch', position: 1, text: 'Reste vom Vortag' })

    const copied = await foodly.mealPlan.copy({ from: '2026-12-14', to: '2026-12-20', targetFrom: '2026-12-21' })
    expect(copied.skipped).toBe(0)
    expect(copied.data.map((e) => [e.date, e.position, e.text])).toEqual([
      ['2026-12-21', 0, 'Suppe'],
      ['2026-12-21', 1, 'Reste vom Vortag'],
    ])

    await foodly.mealPlan.remove(first.id)
    const all = await foodly.mealPlan.list({ from: '2026-12-14', to: '2026-12-27' })
    expect(all.map((e) => e.text)).toEqual(['Reste vom Vortag', 'Suppe', 'Reste vom Vortag'])
    expect(new Set(all.map((e) => e.id)).size).toBe(3)
  })

  it('keeps each user’s plan apart', async () => {
    setStubUser(1)
    await foodly.mealPlan.create({ date: '2026-12-16', meal: 'dinner', text: 'Pizza' })
    setStubUser(2)
    expect(await foodly.mealPlan.list({ from: '2026-12-14', to: '2026-12-20' })).toEqual([])
  })

  it('answers like the backend: 404 for an unknown entry, 422 for invalid input', async () => {
    setStubUser(1)
    await expect(foodly.mealPlan.update(99, { servings: 2 })).rejects.toMatchObject({ status: 404 })
    await expect(foodly.mealPlan.remove(99)).rejects.toMatchObject({ status: 404 })
    await expect(foodly.mealPlan.create({ date: '2026-12-16', meal: 'dinner', text: '  ' })).rejects.toMatchObject({
      status: 422,
    })
    await expect(foodly.mealPlan.create({ date: '2026-02-30', meal: 'dinner', text: 'x' })).rejects.toMatchObject({
      status: 422,
    })
    await expect(foodly.mealPlan.list({ from: '2026-01-01', to: '2026-03-31' })).rejects.toMatchObject({ status: 422 })
    const recipeEntry = await (async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, recipe))
      return foodly.mealPlan.create({ date: '2026-12-16', meal: 'dinner', recipeId: 3 })
    })()
    await expect(foodly.mealPlan.update(recipeEntry.id, { text: 'x' })).rejects.toMatchObject({ status: 422 })
  })

  it('needs a signed-in user', async () => {
    await expect(foodly.mealPlan.list({ from: '2026-12-14', to: '2026-12-20' })).rejects.toThrow('Nicht angemeldet')
  })
})
