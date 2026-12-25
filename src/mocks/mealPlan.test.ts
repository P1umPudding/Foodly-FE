import { afterEach, describe, expect, it } from 'vitest'
import { mockData, mockRequest } from './index'
import { addDays, localISODate } from '../planner/dates'
import type { MealPlanCopyResult, MealPlanEntry } from '../api/protocol'

const day = (offset: number) => localISODate(addDays(new Date(), offset))
const list = (from: number, to: number) =>
  mockRequest('mealPlan.list', { from: day(from), to: day(to) }) as Promise<MealPlanEntry[]>
const MEAL_ORDER = ['breakfast', 'lunch', 'dinner']

const plan = structuredClone(mockData.mealPlan)
const slots = structuredClone(mockData.mealSlots)
const recipes = structuredClone(mockData.recipes)
const groups = structuredClone(mockData.groups)
afterEach(() => {
  mockData.mealPlan = structuredClone(plan)
  mockData.mealSlots = structuredClone(slots)
  mockData.recipes.splice(0, mockData.recipes.length, ...structuredClone(recipes))
  mockData.groups.splice(0, mockData.groups.length, ...structuredClone(groups))
})

describe('mock meal plan data', () => {
  it('has at least 10 entries around today: personal and group, recipe and free text', async () => {
    const entries = await list(-7, 7)
    expect(entries.length).toBeGreaterThanOrEqual(10)
    expect(entries.some((e) => e.groupId === null) && entries.some((e) => e.groupId !== null)).toBe(true)
    expect(entries.some((e) => e.recipe !== null) && entries.some((e) => e.text !== null)).toBe(true)
    expect(entries.every((e) => (e.recipe === null) !== (e.text === null))).toBe(true)
    expect((await list(0, 0)).length).toBeGreaterThan(0)
  })

  it('lists the range sorted by date, meal and position, only from the user’s plans', async () => {
    const entries = await list(0, 6)
    expect(entries.every((e) => e.date >= day(0) && e.date <= day(6))).toBe(true)
    const keys = entries.map((e) => [e.date, MEAL_ORDER.indexOf(e.meal), e.position] as const)
    const sorted = [...keys].sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1] || a[2] - b[2])
    expect(keys).toEqual(sorted)
    // Group 3 is someone else's.
    expect(entries.some((e) => e.groupId === 3)).toBe(false)
    const withRecipe = entries.find((e) => e.recipe?.id === 1)
    expect(withRecipe?.recipe).toMatchObject({ name: 'Spaghetti {Vegan~lucide:leaf} Bolognese', mainImage: { id: 1 } })
  })

  it('refuses a range of more than 62 days', async () => {
    await expect(list(0, 62)).rejects.toMatchObject({ status: 422 })
  })
})

describe('mock meal plan writes', () => {
  it('appends a new entry at the end of its meal', async () => {
    const before = (await list(0, 0)).filter((e) => e.meal === 'dinner' && e.groupId === null)
    const created = (await mockRequest('mealPlan.create', {
      input: { date: day(0), slotId: 3, text: 'Nachtisch', servings: null },
    })) as MealPlanEntry
    expect(created).toMatchObject({ groupId: null, position: before.length, createdBy: 1, recipe: null })
    const dinner = (await list(0, 0)).filter((e) => e.meal === 'dinner' && e.groupId === null)
    expect(dinner[dinner.length - 1]?.id).toBe(created.id)
  })

  it('plans a recipe the whole group sees, and refuses one it doesn’t (rule 4)', async () => {
    // Group 1 (WG Küche: 1, 2, 3) sees recipe 2; recipe 4 is only user 1's.
    const ok = (await mockRequest('mealPlan.create', {
      input: { groupId: 1, date: day(2), slotId: 5, recipeId: 2, servings: 4 },
    })) as MealPlanEntry
    expect(ok.recipe).toMatchObject({ id: 2, name: 'Saftiger Schokokuchen' })
    await expect(
      mockRequest('mealPlan.create', { input: { groupId: 1, date: day(2), slotId: 5, recipeId: 4 } }),
    ).rejects.toMatchObject({ name: 'ApiError', status: 422, code: 'RECIPE_NOT_VISIBLE_TO_GROUP' })
    // The personal plan only needs the caller to see it.
    await expect(
      mockRequest('mealPlan.create', { input: { date: day(2), slotId: 2, recipeId: 4 } }),
    ).resolves.toMatchObject({ recipe: { id: 4 } })
    await expect(
      mockRequest('mealPlan.create', { input: { groupId: 3, date: day(2), slotId: 12, text: 'x' } }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('answers like the backend for a recipe the caller can’t see and for servings', async () => {
    await expect(
      mockRequest('mealPlan.create', { input: { date: day(2), slotId: 2, recipeId: 999 } }),
    ).rejects.toMatchObject({ status: 422, code: 'RECIPE_NOT_VISIBLE' })
    await expect(
      mockRequest('mealPlan.create', { input: { groupId: 1, date: day(2), slotId: 5, recipeId: 999 } }),
    ).rejects.toMatchObject({ status: 422, code: 'RECIPE_NOT_VISIBLE_TO_GROUP' })
    await expect(
      mockRequest('mealPlan.create', { input: { date: day(2), slotId: 2, text: 'Reste', servings: 2 } }),
    ).rejects.toMatchObject({ status: 422 })
    await expect(
      mockRequest('mealPlan.create', { input: { date: day(2), slotId: 2, recipeId: 4, servings: 10000 } }),
    ).rejects.toMatchObject({ status: 422 })
    const rounded = (await mockRequest('mealPlan.create', {
      input: { date: day(2), slotId: 2, recipeId: 4, servings: 2.345 },
    })) as MealPlanEntry
    expect(rounded.servings).toBe(2.35)
    const half = (await mockRequest('mealPlan.create', {
      input: { date: day(2), slotId: 2, recipeId: 4, servings: 1.005 },
    })) as MealPlanEntry
    expect(half.servings).toBe(1.01)
    const text = (await mockRequest('mealPlan.create', {
      input: { date: day(2), slotId: 2, text: 'Reste' },
    })) as MealPlanEntry
    await expect(mockRequest('mealPlan.update', { id: text.id, patch: { servings: 2 } })).rejects.toMatchObject({
      status: 422,
    })
    await expect(mockRequest('mealPlan.update', { id: text.id, patch: { servings: null } })).resolves.toMatchObject({
      servings: null,
    })
  })

  it('moves an entry to the end of the target meal and edits it', async () => {
    const [target] = (await list(1, 1)).filter((e) => e.meal === 'lunch' && e.groupId === null)
    const source = (await list(2, 2)).find((e) => e.text === 'Essen gehen') as MealPlanEntry
    const moved = (await mockRequest('mealPlan.update', {
      id: source.id,
      patch: { date: day(1), slotId: 2, text: 'Pizza' },
    })) as MealPlanEntry
    expect(moved).toMatchObject({ date: day(1), meal: 'lunch', position: target.position + 1, text: 'Pizza' })
    await expect(mockRequest('mealPlan.update', { id: 2, patch: { text: 'kein Freitext' } })).rejects.toMatchObject({
      status: 422,
    })
    await expect(mockRequest('mealPlan.update', { id: 14, patch: { servings: 2 } })).rejects.toMatchObject({
      status: 404,
    })
  })

  it('removes an entry; a second remove is 404', async () => {
    await mockRequest('mealPlan.remove', { id: 4 })
    expect((await list(-7, 7)).some((e) => e.id === 4)).toBe(false)
    await expect(mockRequest('mealPlan.remove', { id: 4 })).rejects.toMatchObject({ status: 404 })
  })

  it('copies a plan’s range and skips recipes the group no longer sees', async () => {
    // Entry 7 (recipe 14) in group 1: take the group's access away.
    const recipe = mockData.recipes.find((r) => r.id === 14)!
    recipe.editorGroups = []
    const result = (await mockRequest('mealPlan.copy', {
      input: { groupId: 1, from: day(0), to: day(6), targetFrom: day(7) },
    })) as MealPlanCopyResult
    expect(result.skipped).toBe(1)
    expect(result.data.map((e) => [e.date, e.meal, e.text ?? e.recipe?.id])).toEqual([
      [day(7), 'dinner', 2],
      [day(10), 'lunch', 'Salat mitbringen'],
    ])
    expect(result.data.every((e) => e.groupId === 1 && e.createdBy === 1)).toBe(true)
    await expect(
      mockRequest('mealPlan.copy', { input: { from: day(0), to: day(31), targetFrom: day(40) } }),
    ).rejects.toMatchObject({ status: 422 })
  })

  it('drops the entries of a deleted recipe or group', async () => {
    await mockRequest('recipes.delete', { id: 1 })
    await mockRequest('groups.delete', { id: 1 })
    const entries = await list(-7, 7)
    expect(entries.some((e) => e.recipe?.id === 1 || e.groupId === 1)).toBe(false)
  })
})
