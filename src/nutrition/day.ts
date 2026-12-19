// A planner day's nutrition (#777): the day's recipe entries summed „pro Person“ (one portion per entry) and „gesamt“
// (each entry's servings). Built on the recipe page's rules (nutritionView): a recipe's own `nutrition` wins over the
// catalog estimate, and a recipe with only some ingredient values still counts, with a hint.
import { hasPortions } from '../api/views'
import { NUTRIENT_ORDER, missingCount, nutritionView, type CatalogById, type NutrientKey, type Totals } from './compute'
import type { MealPlanEntry, Recipe, RecipeId } from '../api/protocol'

// What a recipe of the day looks like to the sum: loaded, still on its way, or failed (network, offline without cache).
export type DayRecipe = { status: 'ready'; recipe: Recipe } | { status: 'loading' } | { status: 'error' }

export type DayGapReason = 'text' | 'noAccess' | 'notLoaded' | 'noValues' | 'noPortions'

export type DayGap = { name: string; reason: DayGapReason }

export type DayNutrition = {
  // Null when no entry counts per person (every recipe without a portion count).
  perPerson: Partial<Totals> | null
  total: Partial<Totals>
  keys: NutrientKey[]
  // Entries that count towards `total`; 0 = nothing to show.
  counted: number
  // Some counted recipe misses values for part of its ingredients (as on the recipe page).
  partial: boolean
  gaps: DayGap[]
  // A recipe of the day is still loading: the sum isn't final yet.
  pending: boolean
}

// The recipe ids the day needs loaded: recipe entries the caller can still see.
export function dayRecipeIds(entries: MealPlanEntry[]): RecipeId[] {
  const ids = entries.flatMap((e) => (e.recipe && e.recipe.name !== null ? [e.recipe.id] : []))
  return [...new Set(ids)]
}

function add(into: Partial<Totals>, values: Partial<Totals>, factor: number) {
  for (const key of NUTRIENT_ORDER) {
    const value = values[key]
    if (value !== undefined) into[key] = (into[key] ?? 0) + value * factor
  }
}

export function dayNutrition(
  entries: MealPlanEntry[],
  recipeOf: (id: RecipeId) => DayRecipe,
  catalog: CatalogById,
  // The ingredient catalog failed to load: an estimate would read every line as unknown, so such a recipe is a gap.
  catalogFailed = false,
): DayNutrition {
  const perPerson: Partial<Totals> = {}
  const total: Partial<Totals> = {}
  const keys = new Set<NutrientKey>()
  const gaps: DayGap[] = []
  let counted = 0
  let perPersonCounted = 0
  let partial = false
  let pending = false

  for (const entry of entries) {
    if (!entry.recipe) {
      if (entry.text !== null) gaps.push({ name: entry.text, reason: 'text' })
      continue
    }
    const { name } = entry.recipe
    if (name === null) {
      gaps.push({ name: 'Kein Zugriff', reason: 'noAccess' })
      continue
    }
    const loaded = recipeOf(entry.recipe.id)
    if (loaded.status === 'loading') {
      pending = true
      continue
    }
    if (loaded.status === 'error') {
      gaps.push({ name, reason: 'notLoaded' })
      continue
    }
    if (catalogFailed && !loaded.recipe.nutrition) {
      gaps.push({ name, reason: 'notLoaded' })
      continue
    }
    const view = nutritionView(loaded.recipe, 1, catalog)
    if (view.source === 'computed' && view.counted === 0) {
      gaps.push({ name, reason: 'noValues' })
      continue
    }
    counted++
    if (view.source === 'computed' && missingCount(view.missing) > 0) partial = true
    for (const key of view.keys) keys.add(key)
    if (view.perPortion && hasPortions(loaded.recipe.sizeNumber)) {
      perPersonCounted++
      add(perPerson, view.perPortion, 1)
      // A recipe entry without servings (older data) counts as the recipe's own portions.
      add(total, view.perPortion, entry.servings ?? (loaded.recipe.sizeNumber as number))
    } else {
      // No portion count: the whole recipe at base size, once.
      add(total, view.total, 1)
      gaps.push({ name, reason: 'noPortions' })
    }
  }

  return {
    perPerson: perPersonCounted > 0 ? perPerson : null,
    total,
    keys: NUTRIENT_ORDER.filter((k) => keys.has(k)),
    counted,
    partial,
    gaps,
    pending,
  }
}

const GAP_SUFFIX: Record<DayGapReason, string> = {
  text: '',
  noAccess: '',
  notLoaded: ' (nicht geladen)',
  noValues: ' (keine Nährwerte)',
  noPortions: ' (keine Portionszahl)',
}

// „Ohne: Pizza vom Italiener, Kuchen (keine Portionszahl)“; null when nothing is left out. A recipe without a portion
// count is in „gesamt“, so the hint names it for „pro Person“ only.
export function gapsHint(gaps: DayGap[]): string | null {
  if (gaps.length === 0) return null
  const names = [...new Set(gaps.map((g) => g.name + GAP_SUFFIX[g.reason]))]
  return `Ohne: ${names.join(', ')}`
}

// „1.850 kcal“: whole kcal with a thousands dot, for the one-line summary (the table keeps formatNutrient).
export function formatKcal(value: number): string {
  return `${String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} kcal`
}
