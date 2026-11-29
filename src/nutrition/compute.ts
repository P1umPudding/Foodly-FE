// Nutrition for the recipe detail (#351). Placeholder data: a static per-100 g table matched by ingredient name, the
// same in mock and REST mode, until the backend's ingredient catalog carries nutrients. ml count as g.
import NUTRIENTS from './nutrients.json'
import { ALL_QUANTITIES } from '../glossary/quantities'
import { findAbbreviation, normalizeUnit } from '../glossary/units'
import { amountValue, hasPortions } from '../api/views'
import { TAG_TOKEN } from '../components/tagTokens'
import type { Nutrition, Recipe, RecipeIngredient } from '../api/protocol'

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

type NutrientEntry = {
  name: string
  aliases: string[]
  pieceGrams?: number
  per100g: Nutrition
}

// "Mehl (Type 405)" and "mehl" are the same entry; no fuzzy matching, so "Tomatenmark" never counts as "Tomaten".
function nameKey(name: string): string {
  return name
    .replace(/\s*\(.*\)\s*$/, '')
    .trim()
    .toLowerCase()
}

const ENTRIES = NUTRIENTS as NutrientEntry[]
const BY_NAME = new Map<string, NutrientEntry>()
for (const e of ENTRIES) for (const n of [e.name, ...e.aliases]) BY_NAME.set(nameKey(n), e)

export function findNutrients(name: string): NutrientEntry | undefined {
  return BY_NAME.get(nameKey(name))
}

function unitKey(unit: string): string {
  return findAbbreviation(unit)?.abbr ?? normalizeUnit(unit)
}

const METRIC: Record<string, number> = { g: 1, kg: 1000, mg: 0.001, ml: 1, cl: 10, l: 1000 }
// General guide values when the quantity table has no row for this ingredient.
const SPOON_FALLBACK: Record<string, number> = { EL: 15, TL: 5, 'Pr.': 0.5, 'Msp.': 0.5, Tasse: 150 }

function quantityGrams(unit: string, entry: NutrientEntry): number | undefined {
  const names = new Set([entry.name, ...entry.aliases].map(nameKey))
  return ALL_QUANTITIES.find((q) => unitKey(q.unit) === unit && names.has(nameKey(q.ingredient)))?.grams
}

export function gramsOf(line: RecipeIngredient, entry: NutrientEntry): number | null {
  const amount = amountValue(line.amount)
  if (amount === null) return null
  const unit = line.unit?.trim() ? unitKey(line.unit) : null
  if (unit === null || unit === 'St.' || unit === 'Zehe' || unit === 'Pck.')
    return entry.pieceGrams ? amount * entry.pieceGrams : null
  if (unit in METRIC) return amount * METRIC[unit]
  const perUnit = quantityGrams(unit, entry) ?? SPOON_FALLBACK[unit]
  return perUnit === undefined ? null : amount * perUnit
}

export type Totals = Record<NutrientKey, number>

function zero(): Totals {
  return { kcal: 0, fat: 0, carbs: 0, protein: 0, sugar: 0, fiber: 0, salt: 0 }
}

function scale(values: Partial<Totals>, factor: number): Partial<Totals> {
  const out: Partial<Totals> = {}
  for (const key of NUTRIENT_KEYS) if (values[key] !== undefined) out[key] = values[key] * factor
  return out
}

// Sum for the recipe at base size. `missing` names every line left out: free text, unknown ingredient, no amount
// or a unit without a gram conversion.
export function computeNutrition(recipe: Pick<Recipe, 'sections'>): {
  base: Totals
  counted: number
  missing: string[]
} {
  const base = zero()
  const missing: string[] = []
  let counted = 0
  for (const line of recipe.sections.flatMap((s) => s.ingredients)) {
    const entry = line.ingredient ? findNutrients(line.ingredient.name) : undefined
    const grams = entry ? gramsOf(line, entry) : null
    if (!entry || grams === null) {
      // The catalog name only ("Salz", not "Salz nach Geschmack"); free text without its tag braces.
      const name = (line.ingredient?.name ?? line.text ?? '').replace(TAG_TOKEN, '$2').trim()
      if (name && !missing.includes(name)) missing.push(name)
      continue
    }
    counted++
    for (const key of NUTRIENT_KEYS) base[key] += ((entry.per100g[key] ?? 0) * grams) / 100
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
  const { base, counted, missing } = computeNutrition(recipe)
  return {
    source: 'computed',
    perPortion: portions === null ? null : scale(base, 1 / portions),
    total: scale(base, factor),
    keys: NUTRIENT_KEYS.filter((k) => REQUIRED.includes(k) || base[k] > 0),
    counted,
    missing,
  }
}

// Fixed German notation like views.ts (no Intl): kcal whole, grams with one decimal.
export function formatNutrient(key: NutrientKey, value: number): string {
  if (key === 'kcal') return `${Math.round(value)} kcal`
  return `${String(Math.round(value * 10) / 10).replace('.', ',')} g`
}
