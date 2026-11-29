import QUANTITIES from './quantities.json'
import { normalizeUnit } from './units'

export type Quantity = { unit: string; ingredient: string; grams: number }

export const ALL_QUANTITIES = QUANTITIES as Quantity[]

// Case-insensitive over unit and ingredient, so "zucker", "el" and the row as shown ("1 EL Zucker") all find it.
export function searchQuantities(query: string): Quantity[] {
  const q = query.trim().toLowerCase().replace(/^1\s+/, '')
  if (q === '') return ALL_QUANTITIES
  return ALL_QUANTITIES.filter((e) => {
    const unit = normalizeUnit(e.unit)
    const ingredient = e.ingredient.toLowerCase()
    return ingredient.includes(q) || unit.includes(normalizeUnit(q)) || `${unit} ${ingredient}`.includes(q)
  })
}

// Fixed German notation like views.ts (no Intl).
export function formatGrams(grams: number): string {
  return `≈ ${String(grams).replace('.', ',')} g`
}
