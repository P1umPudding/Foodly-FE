// Nutrition for the recipe detail (#351), from the ingredient catalog's values per 100 g (#550). Carbohydrates exclude
// fibre there (German labelling), so nothing is subtracted; part of the values are estimates, which the UI says once
// (a hint under the table, „(geschätzt)“ in the popover) instead of marking every number.
import { toGrams } from '../glossary/grams'
import { amountValue, hasPortions, ingredientParts } from '../api/views'
import { TAG_TOKEN } from '../lib/tagTokens'
import { parseTagId } from '../api/tags'
import type { Ingredient, IngredientId, Nutrition, NutritionPer100g, Recipe } from '../api/protocol'

export type NutrientKey = keyof Nutrition
export const NUTRIENT_KEYS: NutrientKey[] = [
  'kcal',
  'fat',
  'saturatedFat',
  'carbs',
  'protein',
  'sugar',
  'fiber',
  'salt',
]
// The table's rows in the order of the EU label. A „davon“ row follows its parent and is indented (NUTRIENT_PARENT);
// a further sub-nutrient needs only a key, an entry here and one in the map.
export const NUTRIENT_ORDER: NutrientKey[] = [
  'kcal',
  'fat',
  'saturatedFat',
  'carbs',
  'sugar',
  'fiber',
  'protein',
  'salt',
]
export const NUTRIENT_PARENT: Partial<Record<NutrientKey, NutrientKey>> = { saturatedFat: 'fat', sugar: 'carbs' }
export const NUTRIENT_LABELS: Record<NutrientKey, string> = {
  kcal: 'Energie',
  fat: 'Fett',
  saturatedFat: 'davon gesättigte Fettsäuren',
  carbs: 'Kohlenhydrate',
  protein: 'Eiweiß',
  sugar: 'davon Zucker',
  fiber: 'Ballaststoffe',
  salt: 'Salz',
}
const REQUIRED: NutrientKey[] = ['kcal', 'fat', 'carbs', 'protein']

export type Totals = Record<NutrientKey, number>

function zero(): Totals {
  return { kcal: 0, fat: 0, saturatedFat: 0, carbs: 0, protein: 0, sugar: 0, fiber: 0, salt: 0 }
}

function scale(values: Partial<Totals>, factor: number): Partial<Totals> {
  const out: Partial<Totals> = {}
  for (const key of NUTRIENT_KEYS) if (values[key] !== undefined) out[key] = values[key] * factor
  return out
}

export type CatalogById = Record<IngredientId, Ingredient | undefined>

// Why a line was left out, by cause (#616): what the reader can fix differs. `unconvertible` carries the quantity as the
// recipe states it (base size), the groups hold each name once.
export type MissingLines = {
  unconvertible: { name: string; quantity: string }[]
  freeText: string[]
  noAmount: string[]
  noValues: string[]
}

const noneMissing = (): MissingLines => ({ unconvertible: [], freeText: [], noAmount: [], noValues: [] })

// How many ingredients the groups name together; a name in two groups counts once.
export function missingCount(missing: MissingLines): number {
  return new Set([
    ...missing.unconvertible.map((m) => m.name),
    ...missing.freeText,
    ...missing.noAmount,
    ...missing.noValues,
  ]).size
}

// Sum for the recipe at base size. `missing` names every line left out, by cause: free text, an entry without values,
// no amount, or an amount whose unit has no gram conversion. A single unknown value counts as 0.
export function computeNutrition(
  recipe: Pick<Recipe, 'sections'>,
  catalog: CatalogById,
): {
  base: Totals
  counted: number
  missing: MissingLines
} {
  const base = zero()
  const missing = noneMissing()
  let counted = 0
  // An entry shown by an alias on one line and by its name on another is still one ingredient (#608): the first label.
  const labels = new Map<string, string>()
  for (const line of recipe.sections.flatMap((s) => s.ingredients)) {
    const entry = line.ingredient ? catalog[line.ingredient.id] : undefined
    const per100g = entry?.nutritionPer100g ?? null
    const amount = amountValue(line.amount)
    const grams = entry && per100g ? toGrams(amount, line.unit, entry) : null
    if (per100g && grams !== null) {
      counted++
      for (const key of NUTRIENT_KEYS) base[key] += ((per100g[key] ?? 0) * grams) / 100
      continue
    }
    // Without the Zusatz ("Salz", not "Salz nach Geschmack"); an alias is followed by the catalog name (#608); free text
    // with its tags as their names (#766).
    const catalogName = entry?.name ?? line.ingredient?.name
    const alias = line.ingredient && line.displayName ? `${line.displayName} · ` : ''
    if (catalogName !== undefined && !labels.has(catalogName)) labels.set(catalogName, alias + catalogName)
    const name = (catalogName === undefined ? (line.text ?? '') : (labels.get(catalogName) ?? catalogName))
      .replace(TAG_TOKEN, (_full, _bang: string, id: string) => parseTagId(id).name)
      .trim()
    if (!name) continue
    // A linked line whose id the catalog lacks has no values either: linking can't help there, so it is no free text.
    const group = !line.ingredient
      ? missing.freeText
      : !per100g
        ? missing.noValues
        : amount === null
          ? missing.noAmount
          : null
    if (group) {
      if (!group.includes(name)) group.push(name)
    } else if (!missing.unconvertible.some((m) => m.name === name)) {
      missing.unconvertible.push({ name, quantity: ingredientParts(line).quantity })
    }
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
  missing: MissingLines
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
      keys: NUTRIENT_ORDER.filter((k) => given[k] !== undefined),
      counted: 0,
      missing: noneMissing(),
    }
  }
  const { base, counted, missing } = computeNutrition(recipe, catalog)
  return {
    source: 'computed',
    perPortion: portions === null ? null : scale(base, 1 / portions),
    total: scale(base, factor),
    keys: NUTRIENT_ORDER.filter((k) => REQUIRED.includes(k) || base[k] > 0),
    counted,
    missing,
  }
}

// Fixed German notation like views.ts (no Intl): kcal whole, grams with one decimal.
export function formatNutrient(key: NutrientKey, value: number): string {
  return key === 'kcal' ? `${Math.round(value)} kcal` : `${String(Math.round(value * 10) / 10).replace('.', ',')} g`
}

const SHORT_LABELS: Record<Exclude<NutrientKey, 'kcal'>, string> = {
  fat: 'Fett',
  saturatedFat: 'ges.',
  carbs: 'Kohlenhydrate',
  protein: 'Eiweiß',
  sugar: 'Zucker',
  fiber: 'Ballaststoffe',
  salt: 'Salz',
}

// One line for the quantity popover (#514): "600 kcal · 60 g Fett · …" for `grams` of the entry. Unknown values are
// left out, never shown as 0; the optional ones only above 0, as in the recipe's table. Null when nothing is known.
export function nutrientLine(per100g: NutritionPer100g, grams = 100): string | null {
  const parts = NUTRIENT_KEYS.flatMap((key) => {
    // The saturated part is told with its fat: "12 g Fett (davon 5 g ges.)".
    if (key === 'saturatedFat') return []
    // `== null`: a catalog cached offline before a nutrient existed lacks the field.
    const per100 = per100g[key]
    if (per100 == null) return []
    const value = (per100 * grams) / 100
    // Rounded, not raw: "0,006 g Zucker" would read "0 g Zucker".
    if (!REQUIRED.includes(key) && formatNutrient(key, value) === formatNutrient(key, 0)) return []
    const shown = formatNutrient(key, value)
    if (key === 'kcal') return [shown]
    const saturated = key === 'fat' ? per100g.saturatedFat : null
    const saturatedShown = saturated == null ? null : formatNutrient('saturatedFat', (saturated * grams) / 100)
    const of = saturatedShown !== null && saturatedShown !== formatNutrient('saturatedFat', 0)
    return [`${shown} ${SHORT_LABELS[key]}${of ? ` (davon ${saturatedShown} ${SHORT_LABELS.saturatedFat})` : ''}`]
  })
  return parts.length > 0 ? parts.join(' · ') : null
}
