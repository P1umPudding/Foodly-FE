// Free tags (#567/#568): the backend creates an unknown tag when a recipe is saved. These rules mirror its
// normalisation so the picker shows what the server will store; the server stays authoritative.
import type { Tag, TagId } from './protocol'

export const TAG_MAX_LENGTH = 40

// As the backend's normalize_tag: trim, drop one leading `#`, collapse inner whitespace.
export function normalizeTagName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').replace(/^#/, '').trim()
}

export const tagKey = (name: string) => normalizeTagName(name).toLowerCase()

// The spelling the backend gives a new tag (canonical_tag_name, #714): normalised, all lowercase, then the first letter
// that starts a word part (not right after a letter or digit) uppercase. A letter whose capital has several characters
// (`ß`) stays lowercase and no later one is raised, so the result is stable. No exception for abbreviations: those only
// exist as curated tags, which keep the admin's name and never pass through here.
export function canonicalTagName(raw: string): string {
  const lowered = normalizeTagName(raw).toLowerCase()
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

export function sameTag(a: TagId, b: TagId): boolean {
  return tagKey(a) === tagKey(b)
}

// Characters as the backend counts them (Unicode scalar values), not UTF-16 units.
export const tagLength = (name: string) => [...name].length
