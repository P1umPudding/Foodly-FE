// Tag tokens in recipe-authored strings, shared by TagText (rendering) and the time-chip parser.
import type { Tag } from '../api/protocol'
import { parseTagId, tagName } from '../api/tags'

// {X} or {!X}; X = tag id (anything but braces). Global flag: use it with matchAll/replace only, never exec/test
// (they would share lastIndex between callers).
export const TAG_TOKEN = /\{(!?)([^{}]+)\}/g

// Where the tag tokens sit in a string, so other parsers (time chips) can leave them alone.
export function tagTokenRanges(value: string): Array<{ start: number; end: number }> {
  return [...value.matchAll(TAG_TOKEN)].map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }))
}

// The tag a token names, rendered from its id (#765): one in the catalog, or a variant whose id carries a symbol ref
// (`{Vegan~fluent:1f331}`) even without a catalog entry. null: an unknown name, which stays literal text.
export function tokenTag(id: string, byId: Record<string, Tag>): { tag: Tag; name: string } | null {
  const known = byId[id]
  if (known) return { tag: known, name: tagName(known) }
  const { name, icon } = parseTagId(id)
  return icon ? { tag: { id, svg: null }, name } : null
}

// A tag-token string as plain text (e.g. for a timer label): tags become their name, unknown tokens stay literal — the
// same choice TagText makes.
export function plainTagText(value: string, byId: Record<string, Tag>): string {
  return value.replace(TAG_TOKEN, (full, _bang: string, id: string) => tokenTag(id, byId)?.name ?? full)
}
