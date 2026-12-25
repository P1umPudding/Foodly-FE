// Free tags (#567/#568): the backend creates an unknown tag when a recipe is saved. These rules mirror its
// normalisation so the picker shows what the server will store; the server stays authoritative.
//
// Tags with their own symbol (#695, spec 2026-12-18-tag-symbole-design.md): a tag is a variant of name and symbol, its
// id `Name` without a symbol and `Name~ref` with one (`Vegan~fluent:1f331`). Normalising, the canonical spelling and
// the length limit apply to the name only; the ref is kept as it is. Shown, searched and compared is the name.
import type { Tag, TagId } from './protocol'

export const TAG_MAX_LENGTH = 40

// A tag's symbol.
export const TAG_ICON_REF = /^(lucide|tabler|fluent):[a-z0-9-]{1,64}$/
// The operator's symbols from before #973: ids with one can still sit in an offline store, a draft or an export file.
const OLD_ICON_REF = /^svg:[0-9a-f]{64}$/

// Split at the first `~` when what follows is a valid ref; otherwise the whole id is the name (an id from before, which
// may still hold a `~`). An id with an old operator symbol is just its name.
export function parseTagId(id: TagId): { name: string; icon: string | null } {
  const at = id.indexOf('~')
  const ref = id.slice(at + 1)
  if (at > 0 && TAG_ICON_REF.test(ref)) return { name: id.slice(0, at), icon: ref }
  if (at > 0 && OLD_ICON_REF.test(ref)) return { name: id.slice(0, at), icon: null }
  return { name: id, icon: null }
}

export const tagIdFor = (name: string, icon: string | null): TagId => (icon ? `${name}~${icon}` : name)

// The tag's name and symbol: its own fields when the backend sends them, else from the id. A ref of no known set (an
// older backend's `svg:<hash>`) is no symbol.
export const tagName = (tag: Pick<Tag, 'id' | 'name'>): string => tag.name ?? parseTagId(tag.id).name
export function tagIconRef(tag: Pick<Tag, 'id' | 'icon'>): string | null {
  if (tag.icon === undefined) return parseTagId(tag.id).icon
  return tag.icon !== null && TAG_ICON_REF.test(tag.icon) ? tag.icon : null
}

// Whether the symbol can be shown yet is TagIcon's business.
export const hasTagSymbol = (tag: Pick<Tag, 'id' | 'icon'>): boolean => tagIconRef(tag) !== null

// As the backend's normalize_tag: trim, drop one leading `#`, collapse inner whitespace; `~` is no longer allowed in a
// name and goes. Applied to the name of an id with a ref, so ids pass through unharmed.
export function normalizeTagName(raw: string): string {
  const { name, icon } = parseTagId(raw.trim())
  const normal = name.trim().replace(/\s+/g, ' ').replace(/^#/, '').replace(/~/g, '').trim()
  return normal === '' ? '' : tagIdFor(normal, icon)
}

export const tagKey = (name: string) => normalizeTagName(name).toLowerCase()

// The spelling the backend gives a new tag (canonical_tag_name, #714): normalised, all lowercase, then the first letter
// that starts a word part (not right after a letter or digit) uppercase. A letter whose capital has several characters
// (`ß`) stays lowercase and no later one is raised, so the result is stable. No exception for abbreviations: those only
// exist as curated tags, which keep the admin's name and never pass through here.
export function canonicalTagName(raw: string): string {
  const { name, icon } = parseTagId(normalizeTagName(raw))
  return tagIdFor(canonicalName(name), icon)
}

function canonicalName(name: string): string {
  const lowered = name.toLowerCase()
  const chars = [...lowered]
  const first = chars.findIndex(
    (c, i) => /\p{Alphabetic}/u.test(c) && (i === 0 || !/[\p{Alphabetic}\p{N}]/u.test(chars[i - 1])),
  )
  if (first < 0) return lowered
  const upper = chars[first].toUpperCase()
  if ([...upper].length !== 1) return lowered
  chars[first] = upper
  return chars.join('')
}

// Tag identity is case-insensitive, and the existing spelling wins. Both sides are normalised: tags from before free
// tags may not be (e.g. „Low  Carb“), and the backend keeps such a tag for an entry that matches it.
export function findTag<T extends Pick<Tag, 'id'>>(tags: Iterable<T>, name: string): T | undefined {
  const key = tagKey(name)
  for (const tag of tags) if (tagKey(tag.id) === key) return tag
  return undefined
}

// The spelling of a new tag or variant (#714, spec M11): exactly that of an existing variant with the same name, else
// canonical. `ref` stays as it is.
export function newTagId(tags: Iterable<Pick<Tag, 'id' | 'name'>>, raw: string, ref: string | null = null): TagId {
  const { name, icon } = parseTagId(normalizeTagName(raw))
  const key = tagKey(name)
  // Normalised: a tag from before may hold „Low  Carb“, the backend would store the new one as „Low Carb“.
  for (const tag of tags) if (tagKey(tagName(tag)) === key) return tagIdFor(normalizeTagName(tagName(tag)), ref ?? icon)
  return tagIdFor(canonicalName(name), ref ?? icon)
}

export function sameTag(a: TagId, b: TagId): boolean {
  return tagKey(a) === tagKey(b)
}

// Characters of the name as the backend counts them (Unicode scalar values, not UTF-16 units); a ref doesn't count.
export const tagLength = (id: string) => [...parseTagId(id).name].length
