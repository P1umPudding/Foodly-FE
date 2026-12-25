// Sends many items in batches. Adding is not idempotent (the server adds the amounts up again), so after a request that
// broke off without an answer the next attempt first compares the list's version, and never sends on its own.
import { ApiError, foodly } from '../api'
import type { ShoppingItemInput, ShoppingList, ShoppingListId } from '../api/protocol'
import { SHOPPING_BATCH_MAX, SHOPPING_LIST_ITEMS_MAX } from '../api/shopping'
import { errorMessage } from '../lib/errorMessage'

export type SendFailure =
  /** Nothing of the rest was stored. */
  | 'refused'
  /** A request broke off; whether it was stored shows only the next attempt. */
  | 'unsure'
  /** The list changed since that request, maybe by it, or a part is on it already. Only the person can tell. */
  | 'changed'
  | 'gone'
/** `added`: how many of the given items are on the list for sure, from the first on. `list`: its newest known state. */
export type SendResult = { added: number; list: ShoppingList | null } & (
  | { status: 'done' }
  | { status: 'failed'; reason: SendFailure; message: string }
)

export const LIST_FULL = `Die Liste ist voll, höchstens ${SHOPPING_LIST_ITEMS_MAX} Artikel.`
const CHANGED = 'Die Verbindung brach ab, und die Liste hat sich seitdem geändert. Vielleicht ist ein Teil schon da.'
const PARTLY =
  'Die letzte Übernahme brach mittendrin ab. Ein Teil der Artikel steht schon auf der Liste. Schau nach, bevor du sie noch einmal hinzufügst.'
const UNSURE = 'Vielleicht ist ein Teil schon auf der Liste. Beim nächsten Versuch prüft Foodly das zuerst.'
const FAILED = 'Hinzufügen fehlgeschlagen'
const BUSY = 'Auf diese Liste wird gerade schon etwas übernommen. Versuch es gleich noch einmal.'

// The list's version before a request whose outcome is unknown. Outside the dialog: closing it (or browser Back) must
// not forget the doubt.
const doubts = new Map<ShoppingListId, number>()
// Lists that got only a part of a takeover. Which part only its dialog knows: another one would send all of it again.
const partly = new Set<ShoppingListId>()
// Lists a send is running for: closing the dialog doesn't stop it, and one from a reopened dialog would add it all twice.
const running = new Set<ShoppingListId>()
export const forgetDoubts = () => {
  doubts.clear()
  partly.clear()
  running.clear()
}

const isStatus = (e: unknown, status: number) => e instanceof ApiError && e.status === status
// An answer below 500 means nothing was stored. A gateway's 5xx can hide a request that got through.
export const maybeStored = (e: unknown) => !(e instanceof ApiError) || e.status >= 500

// The server names the refused rule only in its (English) message; the code is the same for all.
const refusedFor = (e: unknown, what: RegExp) => isStatus(e, 422) && what.test((e as ApiError).message)

// A plan entry deleted or a recipe unshared since the preview must not hold back the whole batch: the items go on the
// list without that origin. A 422 stored nothing, so sending again is safe.
async function addBatch(listId: ShoppingListId, batch: ShoppingItemInput[]): Promise<ShoppingList> {
  try {
    return await foodly.shopping.addItems(listId, batch)
  } catch (e) {
    if (refusedFor(e, /mealPlanEntryId/))
      return addBatch(
        listId,
        batch.map(({ mealPlanEntryId: _, ...item }) => item),
      )
    if (refusedFor(e, /recipeId/))
      return addBatch(
        listId,
        batch.map(({ mealPlanEntryId: _, recipeId: __, ...item }) => item),
      )
    throw e
  }
}

type SendOptions = {
  /** The person looked at the list after `changed` and wants the items sent anyway. */
  confirmed?: boolean
  /** The items are what a send that got only partly through left over. */
  rest?: boolean
}

export async function sendItems(
  listId: ShoppingListId,
  items: ShoppingItemInput[],
  options: SendOptions = {},
): Promise<SendResult> {
  if (running.has(listId)) return { status: 'failed', reason: 'refused', message: BUSY, added: 0, list: null }
  running.add(listId)
  try {
    return await sendBatches(listId, items, options)
  } finally {
    running.delete(listId)
  }
}

async function sendBatches(
  listId: ShoppingListId,
  items: ShoppingItemInput[],
  { confirmed = false, rest = false }: SendOptions,
): Promise<SendResult> {
  let added = 0
  let list: ShoppingList | null = null
  const failed = (reason: SendFailure, message: string): SendResult => ({
    status: 'failed',
    reason,
    message,
    added,
    list,
  })
  const gone = () => {
    doubts.delete(listId)
    partly.delete(listId)
    return failed('gone', 'Diese Liste gibt es nicht mehr.')
  }

  let known: ShoppingList
  try {
    known = list = await foodly.shopping.getLive(listId)
  } catch (e) {
    if (isStatus(e, 404)) return gone()
    const message = errorMessage(e, FAILED)
    return doubts.has(listId) ? failed('unsure', `${message} ${UNSURE}`) : failed('refused', message)
  }
  if (partly.has(listId) && !rest && !confirmed) return failed('changed', PARTLY)
  const doubt = doubts.get(listId)
  if (doubt !== undefined && doubt !== known.version && !confirmed) return failed('changed', CHANGED)
  doubts.delete(listId)

  while (added < items.length) {
    const batch = items.slice(added, added + SHOPPING_BATCH_MAX)
    try {
      known = list = await addBatch(listId, batch)
    } catch (e) {
      if (isStatus(e, 404)) return gone()
      if (refusedFor(e, /at most \d+ items/)) return failed('refused', LIST_FULL)
      if (!maybeStored(e)) return failed('refused', errorMessage(e, FAILED))
      // Not looked up right away: the request may still be running on the server, and an unchanged version would then
      // prove nothing.
      doubts.set(listId, known.version)
      return failed(
        'unsure',
        `${e instanceof ApiError ? 'Der Server meldet einen Fehler.' : 'Die Verbindung brach ab.'} ${UNSURE}`,
      )
    }
    added += batch.length
    if (added < items.length) partly.add(listId)
  }
  partly.delete(listId)
  return { status: 'done', added, list }
}
