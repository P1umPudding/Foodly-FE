// Singular or plural of a catalog ingredient next to its quantity (#532, rule from Kolja's note on PR #565). The unit
// decides who carries the number: without a unit (or "Stück") the name does; a part unit ("2 Zehen Knoblauch",
// "3 Scheiben Tomate") carries it itself and the name stays singular; everything else follows `weightPlural`: weight
// and volume units, containers and amounts (g, EL, Tasse, Dose, Glas, Packung, Bund, Schale, Beutel, Handvoll …) and
// unknown free-text units, which are mostly containers ("1 Dose Tomaten", but "1 Dose Gurke").
// The unit spellings are resolved by unitKey; they are not glossary units (the glossary stays abbreviations.json).
import { unitKey } from './unitKey'
import type { Ingredient } from '../api/protocol'

export type Countable = Pick<Ingredient, 'name' | 'plural' | 'weightPlural'>

// unitKey keys: "pr" is Prise.
const PART_UNITS = new Set([
  ...['zehe', 'scheibe', 'stange', 'blatt', 'spalte', 'ring'],
  ...['kopf', 'knolle', 'zweig', 'stiel', 'pr', 'würfel'],
])

// `amount` is the upper end of the (already scaled) amount, null when there is none or it is not a number ("etwas").
export function catalogName(entry: Countable, amount: number | null, unit: string | null): string {
  if (!entry.plural) return entry.name
  const key = unitKey(unit)
  if (key === '' || key === 'st') return amount !== null && amount > 1 ? entry.plural : entry.name
  if (PART_UNITS.has(key)) return entry.name
  return entry.weightPlural ? entry.plural : entry.name
}

// The name a linked line shows (#608): the alias it was entered with, as it is, else the catalog's name for its quantity.
export function shownName(
  displayName: string | null | undefined,
  entry: Countable,
  amount: number | null,
  unit: string | null,
): string {
  return displayName || catalogName(entry, amount, unit)
}

export type Named = Pick<Ingredient, 'name'> & Partial<Pick<Ingredient, 'plural' | 'aliases'>>

// Every spelling a catalog entry is found by: "Zwiebeln" and "Gemüsezwiebel" both mean "Zwiebel".
export function catalogForms(entry: Named): string[] {
  return [entry.name, entry.plural ?? '', ...(entry.aliases ?? [])].filter((form) => form.trim() !== '')
}

// Whether `form` is one of the entry's aliases and not also its name or plural: only those are a `displayName` (#608).
export function isAlias(entry: Named, form: string): boolean {
  const key = form.trim().toLowerCase()
  const same = (other: string | null | undefined) => other?.trim().toLowerCase() === key
  return !same(entry.name) && !same(entry.plural) && (entry.aliases ?? []).some(same)
}
