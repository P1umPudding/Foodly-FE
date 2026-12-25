// The catalog search of the ingredient fields (editor, shopping list).
import { catalogForms } from '../glossary/plural'
import type { Ingredient } from '../api/protocol'

// How well one spelling fits the (lower-case) text: 0 exact, 1 starts with it, 2 contains it, 3 not at all.
const level = (form: string, lower: string) => {
  const f = form.toLowerCase()
  return f === lower ? 0 : f.startsWith(lower) ? 1 : f.includes(lower) ? 2 : 3
}

// The alias that found the entry, in the catalog's spelling, or null when its name or plural fits at least as well: what
// the line is then shown by (`displayName`, #608).
export function matchedAlias(entry: Ingredient, query: string): string | null {
  const lower = query.trim().toLowerCase()
  if (lower === '') return null
  const best = (forms: string[]) => Math.min(3, ...forms.map((form) => level(form, lower)))
  const aliases = (entry.aliases ?? []).filter((alias) => alias.trim() !== '')
  const fit = best(aliases)
  if (fit === 3 || best([entry.name, ...(entry.plural ? [entry.plural] : [])]) <= fit) return null
  return aliases.find((alias) => level(alias, lower) === fit) ?? null
}

// Exact name first, then names starting with the text: Enter takes the first entry, and it must link the same entry
// that leaving the field would ("Tomaten" before "Tomaten (gehackt)").
// Plural and aliases find the entry too ("Zwiebeln", "Gemüsezwiebel"), ranked by the best of its spellings (#532);
// within a level the name beats the plural and the plural an alias, so "Hähnchenbrust" links its own entry, not the
// one listing it as an alias.
export function catalogMatches(
  catalog: readonly Ingredient[],
  query: string,
): { matches: Ingredient[]; exact: Ingredient | undefined } {
  const lower = query.trim().toLowerCase()
  // No list for an empty field: Enter would otherwise silently link the first catalog entry.
  if (lower === '') return { matches: [], exact: undefined }
  const rank = (entry: Ingredient) =>
    Math.min(...catalogForms(entry).map((form, i) => level(form, lower) * 3 + Math.min(i, 2)))
  const ranked = catalog
    .map((entry) => ({ entry, rank: rank(entry) }))
    .filter((m) => m.rank < 9)
    .sort((a, b) => a.rank - b.rank || a.entry.name.localeCompare(b.entry.name, 'de'))
  return { matches: ranked.map((m) => m.entry), exact: ranked.find((m) => m.rank < 3)?.entry }
}
