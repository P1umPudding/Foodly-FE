import { afterEach, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import { mealSlots } from '../test/mealSlots'
import { slotOfMeal } from './slotOfMeal'

afterEach(() => vi.restoreAllMocks())

it('finds the plan’s slot by the meal’s name, wherever it stands', async () => {
  const [breakfast, lunch, dinner, ...groups] = mealSlots
  const snack = { ...lunch, id: 99, name: 'Snack' }
  vi.spyOn(foodly.mealPlan.slots, 'list').mockResolvedValue([breakfast, snack, dinner, lunch, ...groups])
  await expect(slotOfMeal(null, 'lunch')).resolves.toBe(2)
  await expect(slotOfMeal(null, 'dinner')).resolves.toBe(3)
  await expect(slotOfMeal(4, 'dinner')).resolves.toBe(43)
})

it('falls back to the place in the day, and to none for a plan that is gone', async () => {
  const [breakfast, lunch] = mealSlots
  vi.spyOn(foodly.mealPlan.slots, 'list').mockResolvedValue([breakfast, { ...lunch, name: 'Lunch' }])
  await expect(slotOfMeal(null, 'lunch')).resolves.toBe(2)
  await expect(slotOfMeal(null, 'dinner')).resolves.toBe(2)
  await expect(slotOfMeal(7, 'dinner')).resolves.toBeNull()
})
