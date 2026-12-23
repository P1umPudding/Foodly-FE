// The catalog search of the ingredient fields (editor, shopping list).
import { catalogForms } from '../glossary/plural'
import type { Ingredient } from '../api/protocol'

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
    Math.min(
      ...catalogForms(entry).map((form, i) => {
        const f = form.toLowerCase()
        const level = f === lower ? 0 : f.startsWith(lower) ? 1 : f.includes(lower) ? 2 : 3
        return level * 3 + Math.min(i, 2)
      }),
    )
  const ranked = catalog
    .map((entry) => ({ entry, rank: rank(entry) }))
    .filter((m) => m.rank < 9)
    .sort((a, b) => a.rank - b.rank || a.entry.name.localeCompare(b.entry.name, 'de'))
  return { matches: ranked.map((m) => m.entry), exact: ranked.find((m) => m.rank < 3)?.entry }
}
