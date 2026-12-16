// Singular or plural of a catalog ingredient next to its quantity (#532, rule from Kolja's note on PR #565). The unit
// decides who carries the number: without a unit (or "Stück") the name does; a part unit ("2 Zehen Knoblauch",
// "3 Scheiben Tomate") carries it itself and the name stays singular; everything else follows `weightPlural`: weight
// and volume units, containers and amounts (g, EL, Tasse, Dose, Glas, Packung, Bund, Schale, Beutel, Handvoll …) and
// unknown free-text units, which are mostly containers ("1 Dose Tomaten", but "1 Dose Gurke").
// These word lists serve only this rule; they are not glossary units (the glossary stays abbreviations.json).
import { normalizeUnit } from './units'
import type { Ingredient } from '../api/protocol'

export type Countable = Pick<Ingredient, 'name' | 'plural' | 'weightPlural'>

// Normalised like normalizeUnit (lower case, no trailing dot), singular, plural and short forms.
const PIECE_UNITS = new Set(['stück', 'stücke', 'stk', 'stck', 'st'])
const PART_UNITS = new Set([
  ...['zehe', 'zehen', 'knoblauchzehe', 'knoblauchzehen'],
  ...['scheibe', 'scheiben', 'stange', 'stangen', 'blatt', 'blätter', 'spalte', 'spalten', 'ring', 'ringe'],
  ...['kopf', 'köpfe', 'knolle', 'knollen', 'zweig', 'zweige', 'stiel', 'stiele'],
  ...['prise', 'prisen', 'pr', 'würfel'],
])

// `amount` is the upper end of the (already scaled) amount, null when there is none or it is not a number ("etwas").
export function catalogName(entry: Countable, amount: number | null, unit: string | null): string {
  if (!entry.plural) return entry.name
  const key = normalizeUnit(unit ?? '')
  if (key === '' || PIECE_UNITS.has(key)) return amount !== null && amount > 1 ? entry.plural : entry.name
  if (PART_UNITS.has(key)) return entry.name
  return entry.weightPlural ? entry.plural : entry.name
}

export type Named = Pick<Ingredient, 'name'> & Partial<Pick<Ingredient, 'plural' | 'aliases'>>

// Every spelling a catalog entry is found by: "Zwiebeln" and "Gemüsezwiebel" both mean "Zwiebel".
export function catalogForms(entry: Named): string[] {
  return [entry.name, entry.plural ?? '', ...(entry.aliases ?? [])].filter((form) => form.trim() !== '')
}
