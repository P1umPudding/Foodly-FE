import type { Recipe } from '../api/protocol'
import { parseTagId } from '../api/tags'
import { TAG_TOKEN } from '../lib/tagTokens'

// Lowercase + strip combining diacritics so "apfel" matches "Äpfel", "creme" matches "Crème".
export function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

// Tokens in a name as their tag's name, so a variant's symbol ref is never searched (#766). Needs no catalog.
const tokenNames = (s: string) => s.replace(TAG_TOKEN, (_full, _bang: string, id: string) => parseTagId(id).name)

// Only the name. Blank query matches all.
export function matchesName(name: string, query: string): boolean {
  return normalizeText(tokenNames(name)).includes(normalizeText(query.trim()))
}

// OR over: recipe name, each section name, each tag's name (not its symbol ref, #766). Deliberately NOT ingredient
// names (structured filter) or step text. Blank query matches all.
export function matchesSearch(recipe: Recipe, query: string): boolean {
  const q = normalizeText(query.trim())
  if (q === '') return true
  const haystacks = [
    tokenNames(recipe.name),
    ...recipe.sections.map((s) => tokenNames(s.name ?? '')),
    ...recipe.tags.map((t) => parseTagId(t).name),
  ]
  return haystacks.some((h) => normalizeText(h).includes(q))
}
