// "Mehrere einfügen" (#249): one pasted line → one draft ingredient. Layout per line: [prefix + number] [unit] [rest],
// the rest becoming a catalog ingredient (+ Zusatz) or free text. Rules agreed in the issue's Clarifications.
import { joinAmount, splitAmount } from './amount'
import { UNITS } from './units'
import { catalogForms, isAlias, type Named } from '../glossary/plural'
import type { DraftIngredient } from './draft'
import type { Ingredient } from '../api/protocol'

type CatalogEntry = Pick<Ingredient, 'id'> & Named
export type ParsedIngredient = Omit<DraftIngredient, 'key'>

const NUMBER = String.raw`[\p{Nd}\p{No}]+(?:[.,/][\p{Nd}\p{No}]+)*`
// Optional prefix, then a number with an optional mixed fraction ("1 ½", "1 1/2") and an optional range ("1-2",
// "1 – 2", "1 bis 2"; `i` for "Bis").
const HEAD = new RegExp(
  String.raw`^(?:([^\s\p{Nd}\p{No}]+)\s*)?(${NUMBER}(?:\s+(?:\p{No}|\d+/\d+))?(?:(?:\s*[-–]\s*|\s+bis\s+)${NUMBER})?)`,
  'iu',
)
// Copied lists often keep their bullets or numbering ("- 500 g Mehl", "1. 2 EL Salz"); they'd otherwise end up as prefix.
// "1)" is always numbering; "1." only before another number: in "2. Eier" the 2 is the amount.
const LIST_MARKER = /^(?:(?:[-*•·–]|\d+\)|\d+\.(?=\s+[\p{Nd}\p{No}]))\s+)+/u
// A trailing dot is allowed ("2 EL. Zucker").
const UNIT = /^\s*([^\s,.]+)\.?(?=[\s,]|$)/
// Capitalised words before a number are usually the ingredient ("Knoblauch 2 Zehen"), except these. A lower-case noun
// ("eier 3") still passes as prefix: rare enough not to guess further.
const PREFIX_WORDS = ['etwa', 'knapp', 'gut', 'je', 'ca', 'circa', 'max', 'min']

const isPrefix = (word: string) =>
  !/^\p{Lu}/u.test(word) || word.endsWith('.') || PREFIX_WORDS.includes(word.toLowerCase())

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim()

// The amount and unit at the start of a line ("- ca. 2 EL Zucker" → "ca. 2", "EL", "Zucker"), with list markers dropped.
// Both empty when the line doesn't start with an amount; a unit only counts after a number.
export function stripLeadingAmount(line: string): { amount: string; unit: string; rest: string } {
  let rest = line.trim().replace(LIST_MARKER, '')
  let amount = ''
  let unit = ''

  const head = HEAD.exec(rest)
  if (head && (head[1] === undefined || isPrefix(head[1]))) {
    // Through splitAmount so the prefix rule stays the one of the Menge field (#232); joinAmount gives the field's
    // spelling ("ca.800" → "ca. 800").
    const { amountPrefix, amount: number } = splitAmount(head[0])
    amount = joinAmount(amountPrefix, number)
    rest = rest.slice(head[0].length)
    const known = leadingUnit(rest)
    if (known) {
      unit = known.unit
      rest = known.rest
    }
  }
  return { amount, unit, rest: collapse(rest).replace(/^[\s,.]+/, '') }
}

// A known unit at the start of `text` („EL Zucker“ → „EL“, „Zucker“), or null. The parser only looks for one after a
// number; the admin's free-text grouping (#701) also asks without one, since a unit there would be lost on linking.
export function leadingUnit(text: string): { unit: string; rest: string } | null {
  const token = UNIT.exec(text)
  const known = token && UNITS.find((u) => u.toLowerCase() === token[1].toLowerCase())
  return token && known ? { unit: known, rest: text.slice(token[0].length) } : null
}

export function parseIngredientLine(line: string, catalog: readonly CatalogEntry[]): ParsedIngredient {
  const { amount, unit, rest } = stripLeadingAmount(line)
  return { amount, unit, ...matchCatalog(rest, catalog) }
}

// A catalog row's `text` is its Zusatz; a free-text row's `text` is its name. An empty rest ("500 g") stays a nameless
// free-text row: the user sees it and can add the name, otherwise the save drops it like any nameless row.
// Also the admin's free-text grouping (#701): an exact hit has an empty `text`, a prefix hit keeps the rest as `text`.
export function matchCatalog(
  rest: string,
  catalog: readonly CatalogEntry[],
): Pick<DraftIngredient, 'ingredient' | 'text' | 'displayName'> {
  const lower = rest.toLowerCase()
  // Name, plural and aliases alike, case-insensitive (#532); the line keeps the id, and found by an alias
  // that alias as its shown name (#608).
  // catalogForms lists the name first, then the plural, then aliases: a stable sort keeps "Hähnchenbrust" on its own
  // entry rather than the one that lists it as an alias.
  const entries = catalog
    .flatMap((entry) =>
      catalogForms(entry).map((form, i) => ({
        id: entry.id,
        name: collapse(form).toLowerCase(),
        kind: Math.min(i, 2),
        displayName: isAlias(entry, form) ? form : null,
      })),
    )
    .sort((a, b) => a.kind - b.kind)
  const exact = entries.find((entry) => entry.name === lower)
  if (exact) return { ingredient: exact.id, text: '', displayName: exact.displayName }
  // Longest first: "Tomaten (gehackt) …" must not link "Tomaten".
  const prefix = entries
    .filter(
      (entry) => entry.name !== '' && lower.startsWith(entry.name) && /^[\s,]/.test(lower.slice(entry.name.length)),
    )
    .sort((a, b) => b.name.length - a.name.length)[0]
  if (prefix)
    return {
      ingredient: prefix.id,
      text: rest.slice(prefix.name.length).replace(/^[\s,]+/, ''),
      displayName: prefix.displayName,
    }
  return { ingredient: null, text: rest, displayName: null }
}

export function parseIngredientList(text: string, catalog: readonly CatalogEntry[]): ParsedIngredient[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => parseIngredientLine(line, catalog))
}
