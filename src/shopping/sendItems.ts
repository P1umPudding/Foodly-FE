// Sends many items in batches. Adding is not idempotent (the server adds the amounts up again), so a batch goes out a
// second time only when it surely wasn't stored: after an answer with an error, or when the list still has the version
// it had before a request that broke off without an answer.
import { ApiError, foodly } from '../api'
import type { ShoppingItemInput, ShoppingList, ShoppingListId } from '../api/protocol'
import { SHOPPING_BATCH_MAX, SHOPPING_LIST_ITEMS_MAX } from '../api/shopping'
import { errorMessage } from '../lib/errorMessage'

export type SendProgress = {
  rest: ShoppingItemInput[]
  added: number
  /** The list's version before a batch whose outcome is unknown; null when nothing is in doubt. */
  doubtSince: number | null
}
export type SendResult = SendProgress &
  (
    | { status: 'done'; list: ShoppingList }
    // `changed`: the list changed since the batch in doubt, maybe by it. Only the person can tell.
    | { status: 'failed'; reason: 'error' | 'gone' | 'full' | 'changed'; message: string }
  )

export const startSending = (items: ShoppingItemInput[]): SendProgress => ({ rest: items, added: 0, doubtSince: null })

export const LIST_FULL = `Die Liste ist voll, höchstens ${SHOPPING_LIST_ITEMS_MAX} Artikel.`

const isStatus = (e: unknown, status: number) => e instanceof ApiError && e.status === status

/** `confirmed`: the person looked at the list after `changed` and wants the rest sent anyway. */
export async function sendItems(
  listId: ShoppingListId,
  start: SendProgress,
  { confirmed = false }: { confirmed?: boolean } = {},
): Promise<SendResult> {
  let { rest, added, doubtSince } = start
  const failed = (reason: 'error' | 'gone' | 'full' | 'changed', message: string): SendResult => ({
    status: 'failed',
    reason,
    message,
    rest,
    added,
    doubtSince,
  })
  const listGone = () => failed('gone', 'Diese Liste gibt es nicht mehr.')
  const CHANGED = 'Die Verbindung brach ab, und die Liste hat sich seitdem geändert. Vielleicht ist ein Teil schon da.'

  // Also the baseline that tells later whether a broken-off request arrived.
  let list: ShoppingList
  try {
    list = await foodly.shopping.get(listId)
  } catch (e) {
    return isStatus(e, 404) ? listGone() : failed('error', errorMessage(e, 'Hinzufügen fehlgeschlagen'))
  }
  if (doubtSince !== null && list.version !== doubtSince && !confirmed) return failed('changed', CHANGED)
  doubtSince = null

  while (rest.length > 0) {
    const batch = rest.slice(0, SHOPPING_BATCH_MAX)
    try {
      list = await foodly.shopping.addItems(listId, batch)
    } catch (e) {
      if (isStatus(e, 404)) return listGone()
      if (isStatus(e, 422) && list.items.length + batch.length > SHOPPING_LIST_ITEMS_MAX)
        return failed('full', LIST_FULL)
      // An answer below 500 means nothing was stored. A gateway's 5xx can hide a request that got through.
      if (e instanceof ApiError && e.status < 500) return failed('error', errorMessage(e, 'Hinzufügen fehlgeschlagen'))
      doubtSince = list.version
      try {
        const now = await foodly.shopping.get(listId)
        if (now.version !== doubtSince) return failed('changed', CHANGED)
        doubtSince = null
        return failed(
          'error',
          'Die Verbindung brach ab. Davon wurde nichts gespeichert, du kannst es noch einmal versuchen.',
        )
      } catch (again) {
        // Still no connection: the doubt stays, and the next try looks at the list before it sends.
        return isStatus(again, 404)
          ? listGone()
          : failed('error', 'Die Verbindung brach ab. Versuch es noch einmal, wenn du wieder Netz hast.')
      }
    }
    rest = rest.slice(batch.length)
    added += batch.length
  }
  return { status: 'done', list, rest, added, doubtSince }
}
