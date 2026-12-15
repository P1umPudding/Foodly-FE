// Singular or plural of a catalog ingredient next to its quantity (#532). The unit decides who carries the number:
// without a unit (or "Stück") the name does, a weight or volume unit leaves it to `weightPlural`, any other unit
// ("2 Zehen Knoblauch", "1 Bund Petersilie") carries it itself and the name stays singular.
import { findAbbreviation } from './units'
import type { Ingredient } from '../api/protocol'

export type Countable = Pick<Ingredient, 'name' | 'plural' | 'weightPlural'>

const MEASURES = new Set(['g', 'kg', 'mg', 'ml', 'cl', 'l', 'EL', 'TL', 'Tasse'])

// `amount` is the upper end of the (already scaled) amount, null when there is none or it is not a number ("etwas").
export function catalogName(entry: Countable, amount: number | null, unit: string | null): string {
  if (!entry.plural) return entry.name
  const abbr = unit?.trim() ? (findAbbreviation(unit)?.abbr ?? null) : 'St.'
  if (abbr === 'St.') return amount !== null && amount > 1 ? entry.plural : entry.name
  if (abbr !== null && MEASURES.has(abbr)) return entry.weightPlural ? entry.plural : entry.name
  return entry.name
}

export type Named = Pick<Ingredient, 'name'> & Partial<Pick<Ingredient, 'plural' | 'aliases'>>

// Every spelling a catalog entry is found by: "Zwiebeln" and "Gemüsezwiebel" both mean "Zwiebel".
export function catalogForms(entry: Named): string[] {
  return [entry.name, entry.plural ?? '', ...(entry.aliases ?? [])].filter((form) => form.trim() !== '')
}
