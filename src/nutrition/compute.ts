// Nutrition for the recipe detail (#351), from the ingredient catalog's values per 100 g (#550). Carbohydrates exclude
// fibre there (German labelling), so nothing is subtracted; part of the values are estimates, hence the "≈".
import { toGrams } from '../glossary/grams'
import { amountValue, hasPortions } from '../api/views'
import { TAG_TOKEN } from '../lib/tagTokens'
import type { Ingredient, IngredientId, Nutrition, NutritionPer100g, Recipe } from '../api/protocol'

export type NutrientKey = keyof Nutrition
export const NUTRIENT_KEYS: NutrientKey[] = ['kcal', 'fat', 'carbs', 'protein', 'sugar', 'fiber', 'salt']
export const NUTRIENT_LABELS: Record<NutrientKey, string> = {
  kcal: 'Energie',
  fat: 'Fett',
  carbs: 'Kohlenhydrate',
  protein: 'Eiweiß',
  sugar: 'davon Zucker',
  fiber: 'Ballaststoffe',
  salt: 'Salz',
}
const REQUIRED: NutrientKey[] = ['kcal', 'fat', 'carbs', 'protein']

export type Totals = Record<NutrientKey, number>

function zero(): Totals {
  return { kcal: 0, fat: 0, carbs: 0, protein: 0, sugar: 0, fiber: 0, salt: 0 }
}

function scale(values: Partial<Totals>, factor: number): Partial<Totals> {
  const out: Partial<Totals> = {}
  for (const key of NUTRIENT_KEYS) if (values[key] !== undefined) out[key] = values[key] * factor
  return out
}

export type CatalogById = Record<IngredientId, Ingredient | undefined>

// Sum for the recipe at base size. `missing` names every line left out: free text, an entry without values, no
// amount or a unit without a gram conversion. A single unknown value counts as 0.
export function computeNutrition(
  recipe: Pick<Recipe, 'sections'>,
  catalog: CatalogById,
): {
  base: Totals
  counted: number
  missing: string[]
} {
  const base = zero()
  const missing: string[] = []
  let counted = 0
  for (const line of recipe.sections.flatMap((s) => s.ingredients)) {
    const entry = line.ingredient ? catalog[line.ingredient.id] : undefined
    const per100g = entry?.nutritionPer100g ?? null
    const grams = entry && per100g ? toGrams(amountValue(line.amount), line.unit, entry) : null
    if (!per100g || grams === null) {
      // The catalog name only ("Salz", not "Salz nach Geschmack"); free text without its tag braces.
      const name = (entry?.name ?? line.ingredient?.name ?? line.text ?? '').replace(TAG_TOKEN, '$2').trim()
      if (name && !missing.includes(name)) missing.push(name)
      continue
    }
    counted++
    for (const key of NUTRIENT_KEYS) base[key] += ((per100g[key] ?? 0) * grams) / 100
  }
  return { base, counted, missing }
}

export type NutritionView = {
  source: 'recipe' | 'computed'
  total: Partial<Totals>
  perPortion: Partial<Totals> | null
  // Optional nutrients worth a row: from the source whenever given, computed ones only when above 0.
  keys: NutrientKey[]
  counted: number
  missing: string[]
}

export function nutritionView(
  recipe: Pick<Recipe, 'sections' | 'sizeNumber' | 'nutrition'>,
  factor: number,
  catalog: CatalogById,
): NutritionView {
  const portions = hasPortions(recipe.sizeNumber) ? (recipe.sizeNumber as number) : null
  if (recipe.nutrition) {
    const given: Partial<Totals> = {}
    for (const key of NUTRIENT_KEYS) if (recipe.nutrition[key] !== undefined) given[key] = recipe.nutrition[key]
    return {
      source: 'recipe',
      perPortion: portions === null ? null : given,
      total: scale(given, (portions ?? 1) * factor),
      keys: NUTRIENT_KEYS.filter((k) => given[k] !== undefined),
      counted: 0,
      missing: [],
    }
  }
  const { base, counted, missing } = computeNutrition(recipe, catalog)
  return {
    source: 'computed',
    perPortion: portions === null ? null : scale(base, 1 / portions),
    total: scale(base, factor),
    keys: NUTRIENT_KEYS.filter((k) => REQUIRED.includes(k) || base[k] > 0),
    counted,
    missing,
  }
}

// Fixed German notation like views.ts (no Intl): kcal whole, grams with one decimal. `approx` marks computed values.
export function formatNutrient(key: NutrientKey, value: number, approx = false): string {
  const shown =
    key === 'kcal' ? `${Math.round(value)} kcal` : `${String(Math.round(value * 10) / 10).replace('.', ',')} g`
  return approx ? `≈ ${shown}` : shown
}

const SHORT_LABELS: Record<Exclude<NutrientKey, 'kcal'>, string> = {
  fat: 'Fett',
  carbs: 'Kohlenhydrate',
  protein: 'Eiweiß',
  sugar: 'Zucker',
  fiber: 'Ballaststoffe',
  salt: 'Salz',
}

// One line for the quantity popover (#514): "≈ 600 kcal · 60 g Fett · …" for `grams` of the entry. Unknown values are
// left out, never shown as 0; the optional ones only above 0, as in the recipe's table. Null when nothing is known.
export function nutrientLine(per100g: NutritionPer100g, grams = 100): string | null {
  const parts = NUTRIENT_KEYS.flatMap((key) => {
    // `== null`: a catalog cached offline before a nutrient existed lacks the field.
    const per100 = per100g[key]
    if (per100 == null) return []
    const value = (per100 * grams) / 100
    // Rounded, not raw: "0,006 g Zucker" would read "0 g Zucker".
    if (!REQUIRED.includes(key) && formatNutrient(key, value) === formatNutrient(key, 0)) return []
    const shown = formatNutrient(key, value)
    return [key === 'kcal' ? shown : `${shown} ${SHORT_LABELS[key]}`]
  })
  return parts.length > 0 ? `≈ ${parts.join(' · ')}` : null
}
