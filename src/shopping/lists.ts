// Pure helpers of the shopping lists' overview, and what this device remembers: the list a user opened last and how
// the lists are grouped.
import { SHOPPING_LIST_NAME_MAX } from '../api/shopping'
import type { ShoppingList, ShoppingListId, ShoppingListSummary, UserId } from '../api/protocol'

export function toSummary({ items, id, groupId, name, version, updatedAt }: ShoppingList): ShoppingListSummary {
  return {
    id,
    groupId,
    name,
    version,
    updatedAt,
    openCount: items.filter((i) => !i.checked).length,
    totalCount: items.length,
  }
}

// The server's order: by name, case-insensitive, then by id.
export function withSummary(lists: ShoppingListSummary[], next: ShoppingListSummary): ShoppingListSummary[] {
  return [...lists.filter((l) => l.id !== next.id), next].sort(
    (a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }) || a.id - b.id,
  )
}

export type NameProblem = 'empty' | 'tooLong'

// As the backend counts: trimmed, in characters (an emoji is one), not UTF-16 units.
export function nameProblem(name: string): NameProblem | null {
  const length = [...name.trim()].length
  if (length === 0) return 'empty'
  return length > SHOPPING_LIST_NAME_MAX ? 'tooLong' : null
}

const lastKey = (userId: UserId | null) => `foodly:shopping-last:${userId ?? 'anon'}`

export function rememberLastList(userId: UserId | null, id: ShoppingListId): void {
  try {
    localStorage.setItem(lastKey(userId), String(id))
  } catch {
    // Blocked storage: /shopping then opens the first list.
  }
}

// The list /shopping opens: the last opened one while it exists, otherwise the first.
export function listToOpen(userId: UserId | null, lists: ShoppingListSummary[]): ShoppingListId | null {
  let last: string | null = null
  try {
    last = localStorage.getItem(lastKey(userId))
  } catch {
    // Blocked storage: the first list.
  }
  return (lists.find((l) => String(l.id) === last) ?? lists[0])?.id ?? null
}

export type Grouping = 'categories' | 'recipes'

const GROUPING_KEY = 'foodly:shopping-grouping'

export function rememberGrouping(grouping: Grouping): void {
  try {
    localStorage.setItem(GROUPING_KEY, grouping)
  } catch {
    // Blocked storage: the choice lasts until the list is left.
  }
}

export function storedGrouping(): Grouping {
  try {
    return localStorage.getItem(GROUPING_KEY) === 'recipes' ? 'recipes' : 'categories'
  } catch {
    return 'categories'
  }
}
