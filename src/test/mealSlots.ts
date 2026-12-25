// The standard slots of the personal plan (1 to 3) and of the groups 4 (41 to 43) and 5 (51 to 53).
import { MEALS, standardSlots } from '../api/mealPlan'
import type { Meal, MealSlot } from '../api/protocol'

const slotsOf = (groupId: number | null, from: number): MealSlot[] =>
  standardSlots(groupId, () => from++).map(({ standardMeal: _, ...slot }) => ({ ...slot, entryCount: 0 }))

export const mealSlots: MealSlot[] = [...slotsOf(null, 1), ...slotsOf(4, 41), ...slotsOf(5, 51)]

export const slotIdOf = (meal: Meal, groupId: number | null = null) =>
  mealSlots.filter((s) => s.groupId === groupId)[MEALS.indexOf(meal)].id
