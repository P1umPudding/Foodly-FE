import QUANTITIES from './quantities.json'
import { normalizeUnit } from './units'

export type Quantity = { unit: string; ingredient: string; grams: number }

export const ALL_QUANTITIES = QUANTITIES as Quantity[]

// Case-insensitive over ingredient and unit, so both "zucker" and "el" find "1 EL Zucker".
export function searchQuantities(query: string): Quantity[] {
  const q = normalizeUnit(query)
  if (q === '') return ALL_QUANTITIES
  return ALL_QUANTITIES.filter((e) => e.ingredient.toLowerCase().includes(q) || normalizeUnit(e.unit).includes(q))
}

// Fixed German notation like views.ts (no Intl).
export function formatGrams(grams: number): string {
  return `≈ ${String(grams).replace('.', ',')} g`
}
