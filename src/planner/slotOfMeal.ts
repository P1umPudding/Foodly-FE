// The planer still plans by meal; #845 shows the plan's slots instead and drops this. The API doesn't say which slot is
// which meal, so it goes by the standard slots' names, then by their place in the day.
import { foodly } from '../api'
import { MEALS } from '../api/mealPlan'
import type { GroupId, Meal, MealSlotId } from '../api/protocol'
import { MEAL_LABELS } from './grouping'

export async function slotOfMeal(groupId: GroupId | null, meal: Meal): Promise<MealSlotId | null> {
  const slots = (await foodly.mealPlan.slots.list()).filter((s) => s.groupId === groupId)
  const slot = slots.find((s) => s.name === MEAL_LABELS[meal]) ?? slots[MEALS.indexOf(meal)] ?? slots[slots.length - 1]
  // No slots: a group just left. The save then answers 404.
  return slot?.id ?? null
}
