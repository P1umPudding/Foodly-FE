import { parseTagId, tagKey } from '../api/tags'
import type { TagId } from '../api/protocol'

// „Meinst du …?“ (#568): an existing tag close to a newly created one. Close means, case-insensitively, a Levenshtein
// distance of at most 2 when the new name has 5 or more characters, or one name being a prefix of the other. The
// shorter side of a prefix needs 3 characters, or a one-letter tag would match everything. `candidates` come in
// suggestion order (most used first), which breaks ties. Compared are the names, never a variant's symbol ref (#766):
// another variant of the same name is no typo.
export function similarTag(name: TagId, candidates: readonly TagId[]): TagId | null {
  const nameKey = (id: TagId) => tagKey(parseTagId(id).name)
  const key = nameKey(name)
  const length = [...key].length
  let best: { id: TagId; distance: number } | null = null
  for (const id of candidates) {
    const other = nameKey(id)
    if (other === key) continue
    const distance = closeness(key, length, other)
    if (distance !== null && (best === null || distance < best.distance)) best = { id, distance }
  }
  return best?.id ?? null
}

function closeness(key: string, length: number, other: string): number | null {
  const otherLength = [...other].length
  const [shorter, longer] = length <= otherLength ? [key, other] : [other, key]
  // A prefix counts as far as its missing tail is long, so a typo nearby still wins over a much longer tag.
  if (Math.min(length, otherLength) >= 3 && longer.startsWith(shorter)) return Math.abs(length - otherLength)
  if (length >= 5 && Math.abs(length - otherLength) <= 2) {
    const d = levenshtein(key, other)
    if (d <= 2) return d
  }
  return null
}

function levenshtein(a: string, b: string): number {
  const s = [...a]
  const t = [...b]
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j)
  for (let i = 1; i <= s.length; i++) {
    const row = [i]
    for (let j = 1; j <= t.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1))
    }
    prev = row
  }
  return prev[t.length]
}
