import type { UserId } from '../api/protocol'
import { DEFAULT_STATE, type ListState } from './state'
import { fromSearchParams, toSearchParams } from './url'

const VERSION = 1
const keyFor = (userId: UserId | null) => `foodly:list-state:${userId ?? 'anon'}`

// search is deliberately never persisted (it starts empty on each open).
type Persisted = Omit<ListState, 'search'>

export function loadPersisted(userId: UserId | null): Persisted | null {
  try {
    const raw = localStorage.getItem(keyFor(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { version?: number; state?: unknown }
    if (parsed.version !== VERSION || !isRecord(parsed.state)) return null
    // Stored state may come from another build or hand-edited storage. It goes through the same validation as a URL,
    // so an unknown value falls back to its default instead of leaking into nav links (?sort=date) or crashing the
    // list. The type guards cover what the round trip can't: toSearchParams iterates arrays (a string would split
    // into letters) and stringifies everything else.
    const s = parsed.state
    const merged: ListState = {
      ...DEFAULT_STATE,
      ...(s as Partial<ListState>), // unchecked here; the guards below and the round trip validate every field
      categories: Array.isArray(s.categories) ? (s.categories as number[]) : [],
      tags: Array.isArray(s.tags) ? s.tags.filter((t): t is string => typeof t === 'string') : [],
      ingredients: Array.isArray(s.ingredients) ? (s.ingredients as number[]) : [],
      durationMax: typeof s.durationMax === 'number' ? s.durationMax : null,
      grouped: typeof s.grouped === 'boolean' ? s.grouped : DEFAULT_STATE.grouped,
      search: '',
    }
    const { search: _search, ...rest } = fromSearchParams(toSearchParams(merged))
    return rest
  } catch {
    return null // corrupt/unavailable storage → fall back to defaults
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export function savePersisted(userId: UserId | null, state: ListState): void {
  try {
    const { search: _search, ...rest } = state
    localStorage.setItem(keyFor(userId), JSON.stringify({ version: VERSION, state: rest }))
  } catch {
    // storage full/blocked → silently skip; persistence is best-effort
  }
}

// Which category groups the user has collapsed (group keys, e.g. 'cat-3' / 'uncat').
// Separate from ListState: it's a personal UI preference, not part of the
// shareable URL. `null` = nothing stored yet (caller picks a default).
const collapseKeyFor = (userId: UserId | null) => `foodly:list-collapsed:${userId ?? 'anon'}`

export function loadCollapsed(userId: UserId | null): string[] | null {
  try {
    const raw = localStorage.getItem(collapseKeyFor(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : null
  } catch {
    return null
  }
}

export function saveCollapsed(userId: UserId | null, keys: Iterable<string>): void {
  try {
    localStorage.setItem(collapseKeyFor(userId), JSON.stringify([...keys]))
  } catch {
    // best-effort
  }
}
