// „Aus dem Plan“ (#826): the recipes one plan holds in a period, each with the entry's servings.
import { ApiError, foodly } from '../api'
import type { MealPlanEntry, MealPlanRange, Recipe, RecipeId } from '../api/protocol'
import { daysBetween, formatDayLabel, parseISODate } from '../planner/dates'
import { filterEntries, type PlanTarget } from '../planner/urlState'
import { servingsFactor, type TakeoverSource } from './takeover'

const PARALLEL = 6
const RANGE_DAYS_MAX = 62

/** What is wrong with a typed period, in words; null when it can be loaded. */
export function rangeProblem(range: MealPlanRange): string | null {
  const from = parseISODate(range.from)
  const to = parseISODate(range.to)
  if (!from || !to) return 'Gib beide Tage an.'
  if (to < from) return '„Bis“ liegt vor „Von“.'
  return daysBetween(from, to) >= RANGE_DAYS_MAX ? `Höchstens ${RANGE_DAYS_MAX} Tage auf einmal.` : null
}

export type PlanSources = {
  sources: TakeoverSource[]
  /** Entries of the period at all, free text included. */
  planned: number
  /** Recipes left out because the user can't see them (any more). */
  noAccess: number
  /** „Überlegungen“ (entries without a slot, #846) with a recipe, left out above: how many, and the plan with them. */
  loose?: { count: number; all: PlanSources }
}

const noAccessError = (e: unknown) => e instanceof ApiError && (e.status === 403 || e.status === 404)

export async function loadPlanSources(range: MealPlanRange, plan: PlanTarget): Promise<PlanSources> {
  const entries = filterEntries(await foodly.mealPlan.list(range), plan)
  const ids = [...new Set(entries.flatMap((e) => (e.recipe && e.recipe.name !== null ? [e.recipe.id] : [])))]
  const recipes = new Map<RecipeId, Recipe>()
  // A few at a time: a long period can name dozens of recipes.
  const queue = [...ids]
  const work = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      try {
        recipes.set(id, await foodly.getRecipe(id, { opened: false }))
      } catch (e) {
        if (!noAccessError(e)) throw e
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, work))

  const sourcesOf = (some: MealPlanEntry[]): PlanSources => {
    const planned = some.flatMap((e) => (e.recipe ? [{ entry: e, recipeId: e.recipe.id }] : []))
    return {
      planned: some.length,
      noAccess: new Set(planned.filter((p) => !recipes.has(p.recipeId)).map((p) => p.recipeId)).size,
      sources: planned.flatMap(({ entry, recipeId }) => {
        const recipe = recipes.get(recipeId)
        if (!recipe) return []
        const date = parseISODate(entry.date)
        const day = date ? formatDayLabel(date) : entry.date
        return [
          {
            recipe,
            factor: servingsFactor(entry.servings, recipe.sizeNumber),
            entry: { id: entry.id, day: entry.slotId === null ? `${day}, Überlegung` : day },
          },
        ]
      }),
    }
  }
  const inSlots = entries.filter((e) => e.slotId !== null)
  const loose = entries.filter((e) => e.slotId === null)
  // At the end, so the rows before them keep their keys (and ticks) whether they are in or not.
  const all = sourcesOf([...inSlots, ...loose])
  const count = loose.filter((e) => e.recipe).length
  return count === 0 ? all : { ...sourcesOf(inSlots), loose: { count, all } }
}
