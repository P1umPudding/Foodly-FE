// The glossary's quantity table (#350), built from the ingredient catalog (#550): each entry's own unit weights, plus
// EL and TL through its density where it has no own weight for them. Tasse is left out of the table on purpose: with
// several hundred dense entries it would add as many rows again, and toGrams still converts it.
import { gramsPerUnit } from './grams'
import { findAbbreviation } from './units'
import { unitKey } from './unitKey'
import type { Ingredient } from '../api/protocol'

export type Quantity = { id: number; unit: string; ingredient: string; grams: number }

const DENSITY_UNITS = ['EL', 'TL']

// Catalog units are stored normalised ("pck", "scheibe"): shown as the glossary's short form or capitalised.
function displayUnit(unit: string): string {
  return findAbbreviation(unit)?.abbr ?? unit.charAt(0).toUpperCase() + unit.slice(1)
}

export function quantitiesOf(catalog: readonly Ingredient[]): Quantity[] {
  const rows: Quantity[] = []
  for (const entry of [...catalog].sort((a, b) => a.name.localeCompare(b.name, 'de'))) {
    const weights = entry.unitWeights ?? []
    const own = new Set(weights.map((w) => unitKey(w.unit)))
    for (const w of weights)
      rows.push({ id: entry.id, unit: displayUnit(w.unit), ingredient: entry.name, grams: w.grams })
    for (const unit of DENSITY_UNITS) {
      const grams = own.has(unitKey(unit)) ? null : gramsPerUnit(unit, entry)
      if (grams !== null) rows.push({ id: entry.id, unit, ingredient: entry.name, grams })
    }
  }
  return rows
}

// Case-insensitive over unit and ingredient, so "zucker", "el" and the row as shown ("1 EL Zucker") all find it.
export const normalizeQuery = (query: string): string => query.trim().toLowerCase().replace(/^1\s+/, '')

export function searchQuantities(rows: Quantity[], query: string): Quantity[] {
  const q = normalizeQuery(query)
  if (q === '') return rows
  const qUnit = unitKey(q)
  return rows.filter((e) => {
    const unit = e.unit.toLowerCase()
    const ingredient = e.ingredient.toLowerCase()
    return ingredient.includes(q) || unitKey(e.unit) === qUnit || `${unit} ${ingredient}`.includes(q)
  })
}

// Fixed German notation like views.ts (no Intl), one decimal at most.
export function formatGrams(grams: number): string {
  return `≈ ${String(Math.round(grams * 10) / 10).replace('.', ',')} g`
}

// One expandable row per ingredient (#742). By id, not by name: two catalog entries with the same name stay apart.
// Order of groups and of each group's units as in `rows` (sorted by name in quantitiesOf).
export type QuantityGroup = { id: number; ingredient: string; quantities: Quantity[] }

export function groupQuantities(rows: readonly Quantity[]): QuantityGroup[] {
  const groups = new Map<number, QuantityGroup>()
  for (const row of rows) {
    const group = groups.get(row.id)
    if (group) group.quantities.push(row)
    else groups.set(row.id, { id: row.id, ingredient: row.ingredient, quantities: [row] })
  }
  return [...groups.values()]
}

export const quantityCount = (n: number): string => (n === 1 ? '1 Menge' : `${n} Mengen`)
