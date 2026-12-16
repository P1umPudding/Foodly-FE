// Plan entries grouped for display: the period's days in order, each with the three meals in order.
import { MEALS } from '../api/mealPlan'
import type { Meal, MealPlanEntry } from '../api/protocol'
import { addDays, daysBetween, localISODate } from './dates'

export const MEAL_LABELS: Record<Meal, string> = { breakfast: 'Frühstück', lunch: 'Mittag', dinner: 'Abend' }

export type PlanDay = { date: Date; iso: string; meals: { meal: Meal; entries: MealPlanEntry[] }[] }

// Entries keep their order from the server (date, meal, position).
export function groupByDayAndMeal(entries: MealPlanEntry[], from: Date, to: Date): PlanDay[] {
  return Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => {
    const date = addDays(from, i)
    const iso = localISODate(date)
    const ofDay = entries.filter((e) => e.date === iso)
    return { date, iso, meals: MEALS.map((meal) => ({ meal, entries: ofDay.filter((e) => e.meal === meal) })) }
  })
}
