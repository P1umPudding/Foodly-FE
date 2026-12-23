// Opened shopping lists kept for the shop without network (#827). What is stored is the server's answer; ticks still
// waiting for upload live only in the queue (`queuedTicks`) and are laid over it where a list is shown, so neither a
// polling answer nor a reload can cover them.
import { connectionType } from '../../native/network'
import { toSummary, withSummary } from '../../shopping/lists'
import type { ShoppingList, ShoppingListId, ShoppingListSummary } from '../protocol'
import { readCatalog, serial, writeCatalog } from './cache'
import { clearOfflineShopping, offlineDelete, offlineEntries, offlineGet, offlinePut } from './db'
import { loadOfflineSettings } from './settings'

type KeptList = { userId: number; list: ShoppingList }

const listKey = (userId: number, id: ShoppingListId) => `${userId}:${id}`
const OVERVIEW = 'shoppingLists'

/** Lists are read and ticked offline: offline mode on and „Einkaufslisten speichern“ not „Aus“. */
export function listsOffline(): boolean {
  const { enabled, shoppingLists } = loadOfflineSettings()
  return enabled && shoppingLists !== 'off'
}

/** Whether an opened list may be stored on the current connection. */
export async function canKeepLists(): Promise<boolean> {
  if (!listsOffline()) return false
  return loadOfflineSettings().shoppingLists === 'always' || (await connectionType()) === 'wifi'
}

/** `onlyIfKept`: refreshes an existing copy without adding one. An older answer never replaces a newer copy. */
export function keepList(userId: number, list: ShoppingList, { onlyIfKept = false } = {}): Promise<void> {
  return serial(async () => {
    const key = listKey(userId, list.id)
    const kept = await offlineGet<KeptList>('shopping', key)
    if (kept ? kept.list.version > list.version : onlyIfKept) return
    await offlinePut('shopping', key, { userId, list } satisfies KeptList)
    await changeOverview(userId, (lists) => withSummary(lists, toSummary(list)))
  })
}

export async function readKeptList(userId: number, id: ShoppingListId): Promise<ShoppingList | undefined> {
  return (await offlineGet<KeptList>('shopping', listKey(userId, id)))?.list
}

export function dropKeptList(userId: number, id: ShoppingListId): Promise<void> {
  return serial(async () => {
    await offlineDelete('shopping', listKey(userId, id))
    await changeOverview(userId, (lists) => lists.filter((l) => l.id !== id))
  })
}

// So a list made or deleted since the overview was loaded is offered, or not, without network.
async function changeOverview(userId: number, next: (lists: ShoppingListSummary[]) => ShoppingListSummary[]) {
  const lists = await readListOverview(userId)
  if (lists) await writeCatalog(userId, OVERVIEW, next(lists))
}

/** The overview of all lists; copies of lists that are no longer in it (deleted, group left) go. */
export function keepListOverview(userId: number, lists: ShoppingListSummary[]): Promise<void> {
  return serial(async () => {
    await writeCatalog(userId, OVERVIEW, lists)
    const known = new Set(lists.map((l) => l.id))
    for (const { key, value } of await offlineEntries<KeptList>('shopping'))
      if (value.userId === userId && !known.has(value.list.id)) await offlineDelete('shopping', key)
  })
}

export const readListOverview = (userId: number) => readCatalog<ShoppingListSummary[]>(userId, OVERVIEW)

/** „Nur Einkaufslisten löschen“: the copies and the overview on this device; the queue stays. */
export const clearKeptLists = (userId: number) => serial(() => clearOfflineShopping(`${userId}:catalog:${OVERVIEW}`))
