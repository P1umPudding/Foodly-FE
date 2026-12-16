// The tag suggestions shared by the TagPicker and the text fields' tag insertion (#569): one ordering, one rule for
// when a typed name offers „hinzufügen“, one rule for taking a typed name.
import { TAG_MAX_LENGTH, findTag, normalizeTagName, tagKey, tagLength } from '../../api/tags'
import type { Tag, TagId } from '../../api/protocol'

export type TagOption = { kind: 'tag'; id: TagId } | { kind: 'create'; name: TagId }

export const SUGGESTED_TAGS = 8

// A name `TAG_TOKEN` can carry: no braces, and no leading `!`, which the token reads as „als Wort“.
export const tokenizable = (name: string) => !/[{}]/.test(name) && !name.startsWith('!')

type Filter = {
  // Tags that are no option (already chosen in the picker); also no „hinzufügen“ for them.
  excluded?: (id: TagId) => boolean
  // Text fields: only names that make a valid token.
  tokenOnly?: boolean
}

// Empty query: the most used tags (the catalog's server order). Otherwise every tag containing the text
// (case-insensitive), the exact match on top, then „„X“ hinzufügen“ when the normalised text is a new, valid name.
export function tagOptions(list: Tag[], query: string, { excluded = () => false, tokenOnly = false }: Filter = {}) {
  const usable = (id: TagId) => !excluded(id) && (!tokenOnly || tokenizable(id))
  const typed = normalizeTagName(query)
  if (typed === '')
    return list
      .filter((t) => usable(t.id))
      .slice(0, SUGGESTED_TAGS)
      .map((t): TagOption => ({ kind: 'tag', id: t.id }))
  const key = tagKey(typed)
  const creatable = !findTag(list, typed) && usable(typed) && tagLength(typed) <= TAG_MAX_LENGTH
  return [
    ...list
      .filter((t) => usable(t.id) && tagKey(t.id).includes(key))
      // A stable sort: the exact match on top, the rest in usage order.
      .sort((a, b) => Number(tagKey(b.id) === key) - Number(tagKey(a.id) === key))
      .map((t): TagOption => ({ kind: 'tag', id: t.id })),
    ...(creatable ? [{ kind: 'create' as const, name: typed }] : []),
  ]
}

// A typed name as a tag for a text token: the existing one (case-insensitively, its spelling wins) or a new one added
// to the catalog. null: nothing to take (empty, too long, or no valid token).
export function takeTagName(
  list: Tag[],
  raw: string,
  add: (name: TagId) => Tag,
): { id: TagId; created: boolean } | null {
  const name = normalizeTagName(raw)
  if (name === '') return null
  const existing = findTag(list, name)
  if (existing) return tokenizable(existing.id) ? { id: existing.id, created: false } : null
  if (tagLength(name) > TAG_MAX_LENGTH || !tokenizable(name)) return null
  return { id: add(name).id, created: true }
}
