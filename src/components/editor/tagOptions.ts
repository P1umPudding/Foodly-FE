// The tag suggestions shared by the TagPicker and the text fields' tag insertion (#569): one ordering, one rule for
// when a typed name offers „hinzufügen“, one rule for taking a typed name.
import {
  TAG_MAX_LENGTH,
  findTag,
  newTagId,
  normalizeTagName,
  parseTagId,
  tagKey,
  tagLength,
  tagName,
} from '../../api/tags'
import type { Tag, TagId } from '../../api/protocol'

// `tag`: a server hit (#700) the local catalog doesn't know, with its icon and numbers. `symbol`: „„X“ mit Symbol …“,
// a new variant of the name, whose symbol the IconPicker asks for (#772).
export type TagOption =
  | { kind: 'tag'; id: TagId; tag?: Tag }
  | { kind: 'create'; name: TagId }
  | { kind: 'symbol'; name: string }

export const SUGGESTED_TAGS = 8

// A name `TAG_TOKEN` can carry: no braces, and no leading `!`, which the token reads as „als Wort“.
export const tokenizable = (name: string) => !/[{}]/.test(name) && !name.startsWith('!')

type Filter = {
  // Tags that are no option (already chosen in the picker); also no „hinzufügen“ for them.
  excluded?: (id: TagId) => boolean
  // Text fields: only names that make a valid token.
  tokenOnly?: boolean
  // The server's hits for the query (all tags of all users, #700), mixed in after the local ones.
  found?: Tag[]
}

// Empty query: the most used tags (the catalog's server order). Otherwise every tag containing the text
// (case-insensitive), the exact match on top, then the server's hits the catalog doesn't have (appended, so the list
// doesn't jump when they arrive), then „„X“ hinzufügen“ when the text is a new, valid name, in its canonical spelling.
export function tagOptions(
  list: Tag[],
  query: string,
  { excluded = () => false, tokenOnly = false, found = [] }: Filter = {},
) {
  const usable = (id: TagId) => !excluded(id) && (!tokenOnly || tokenizable(id))
  const typed = normalizeTagName(query)
  if (typed === '')
    return list
      .filter((t) => usable(t.id))
      .slice(0, SUGGESTED_TAGS)
      .map((t): TagOption => ({ kind: 'tag', id: t.id }))
  // Hits on the name only, never on a variant's symbol ref (#766).
  const key = tagKey(typed)
  const nameKey = (t: Tag) => tagKey(tagName(t))
  const local = list
    .filter((t) => usable(t.id) && nameKey(t).includes(key))
    // A stable sort: the exact match on top, the rest in usage order.
    .sort((a, b) => Number(nameKey(b) === key) - Number(nameKey(a) === key))
  const remote = found.filter(
    (t, i) => usable(t.id) && nameKey(t).includes(key) && !findTag(list, t.id) && findTag(found, t.id) === found[i],
  )
  const name = newTagId([...list, ...found], typed)
  const creatable = !findTag(list, typed) && !findTag(found, typed) && usable(name) && tagLength(name) <= TAG_MAX_LENGTH
  // Also for a name that exists: a variant takes its spelling. Not for a typed ref (`Vegan~lucide:leaf`): that's a
  // tag of its own.
  const variant = tagName({ id: newTagId([...list, ...found], typed) })
  const symbolic =
    !parseTagId(typed).icon && (!tokenOnly || tokenizable(variant)) && tagLength(variant) <= TAG_MAX_LENGTH
  return [
    ...local.map((t): TagOption => ({ kind: 'tag', id: t.id })),
    ...remote.map((t): TagOption => ({ kind: 'tag', id: t.id, tag: t })),
    ...(creatable ? [{ kind: 'create' as const, name }] : []),
    ...(symbolic ? [{ kind: 'symbol' as const, name: variant }] : []),
  ]
}

// A typed name as a tag for a text token: the existing one (case-insensitively, its spelling wins), locally or among
// the server's hits, or a new one in the spelling of a same-named variant, else canonical (#714); both join the catalog. `created`: new to the
// catalog. `tag`: the catalog's entry, for its icon. null: nothing to take (empty, too long, or no valid token).
export function takeTagName(
  list: Tag[],
  raw: string,
  add: (tag: TagId | Tag) => Tag,
  found: Tag[] = [],
): { id: TagId; created: boolean; tag: Tag } | null {
  const name = normalizeTagName(raw)
  if (name === '') return null
  const existing = findTag(list, name)
  if (existing) return tokenizable(existing.id) ? { id: existing.id, created: false, tag: existing } : null
  const remote = findTag(found, name)
  if (remote) {
    if (!tokenizable(remote.id)) return null
    const tag = add(remote)
    return { id: tag.id, created: true, tag }
  }
  // A new variant (`Name~ref`, #772) takes the spelling of an existing one; a plain new name too.
  const canonical = newTagId([...list, ...found], name)
  if (tagLength(canonical) > TAG_MAX_LENGTH || !tokenizable(canonical)) return null
  const tag = add(canonical)
  return { id: tag.id, created: true, tag }
}
