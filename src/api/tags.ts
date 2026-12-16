// Free tags (#567/#568): the backend creates an unknown tag when a recipe is saved. These rules mirror its
// normalisation so the picker shows what the server will store; the server stays authoritative.
import type { Tag, TagId } from './protocol'

export const TAG_MAX_LENGTH = 40

// As the backend's normalize_tag: trim, drop one leading `#`, collapse inner whitespace.
export function normalizeTagName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').replace(/^#/, '').trim()
}

export const tagKey = (name: string) => normalizeTagName(name).toLowerCase()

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
