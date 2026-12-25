// Creates a list without ever creating it twice (#862): creating is not idempotent, so after a request that broke off
// without an answer the next attempt for the same list first looks whether it exists by now. A list whose items never
// arrived is taken again, so a new try goes through `sendItems`' own check instead of onto a second list.
import { ApiError, foodly } from '../api'
import type { ShoppingList, ShoppingListId, ShoppingListInput } from '../api/protocol'
import { maybeStored } from './sendItems'

// All outside the dialog: closing it (or browser Back) must not forget them.
// The lists known before the request whose outcome is unknown.
const doubts = new Map<string, ReadonlySet<ShoppingListId>>()
const unfilled = new Map<string, ShoppingListId>()
const running = new Map<string, Promise<ShoppingList>>()
export const forgetCreateDoubts = () => [doubts, unfilled, running].forEach((m) => m.clear())

const keyOf = ({ name, groupId }: ShoppingListInput) => JSON.stringify([groupId ?? null, name])

/** The items are on the list: from now on the same name means another new list. */
export function listFilled({ id, name, groupId }: ShoppingList) {
  doubts.delete(keyOf({ name, groupId: groupId ?? undefined }))
  for (const [key, listId] of unfilled) if (listId === id) unfilled.delete(key)
}

export function createOnce(input: ShoppingListInput, knownIds: ShoppingListId[]): Promise<ShoppingList> {
  const key = keyOf(input)
  const request = running.get(key) ?? findOrCreate(key, input, knownIds).finally(() => running.delete(key))
  running.set(key, request)
  return request
}

async function findOrCreate(key: string, input: ShoppingListInput, knownIds: ShoppingListId[]): Promise<ShoppingList> {
  const isWanted = (l: { name: string; groupId: number | null }) =>
    l.name === input.name && l.groupId === (input.groupId ?? null)

  const unfilledId = unfilled.get(key)
  if (unfilledId !== undefined) {
    const list = await foodly.shopping.getLive(unfilledId).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 404) return null
      throw e
    })
    // Renamed meanwhile, it is no longer the list asked for.
    if (list && isWanted(list)) return list
    unfilled.delete(key)
  }

  const before = doubts.get(key)
  if (before) {
    const stored = (await foodly.shopping.lists()).find((l) => !before.has(l.id) && isWanted(l))
    if (stored) {
      const list = await foodly.shopping.getLive(stored.id)
      doubts.delete(key)
      unfilled.set(key, list.id)
      return list
    }
  }
  try {
    const list = await foodly.shopping.create(input)
    doubts.delete(key)
    unfilled.set(key, list.id)
    return list
  } catch (e) {
    if (maybeStored(e)) doubts.set(key, before ?? new Set(knownIds))
    else doubts.delete(key)
    throw e
  }
}
