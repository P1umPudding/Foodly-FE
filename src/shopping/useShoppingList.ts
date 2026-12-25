// One shopping list. A 404 is its own state, `gone` (deleted, or the user left the group), not an error to retry.
// Ticks show at once: they lie over the server's answer until their request has settled.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from '@postxl/ui-components'
import { ApiError, foodly } from '../api'
import type { ShoppingItem, ShoppingItemId, ShoppingList, ShoppingListId } from '../api/protocol'
import { errorMessage } from '../lib/errorMessage'
import { toError } from '../lib/toError'

type ListState = { key: string } & (
  | { status: 'loading' | 'gone'; data: null; error: null }
  | { status: 'ready'; data: ShoppingList; error: null }
  | { status: 'error'; data: null; error: Error }
)

const loading = (key: string): ListState => ({ key, status: 'loading', data: null, error: null })
const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404

// `id` null: no list to load (none chosen yet), which stays 'loading'.
export function useShoppingList(id: ShoppingListId | null, userId: number | null) {
  const key = `${userId}/${id}`
  const [state, setState] = useState<ListState>(() => loading(key))
  const [nonce, setNonce] = useState(0)
  const reload = useCallback(() => setNonce((n) => n + 1), [])
  // Item ids are unique across lists, so both outlive a change of list.
  const [ticks, setTicks] = useState<ReadonlyMap<ShoppingItemId, boolean>>(new Map())
  const [removed, setRemoved] = useState<ReadonlySet<ShoppingItemId>>(new Set())

  // The newest answer per list, to a write or the polling: a load that overlaps a write may still bring the state
  // before it.
  const newest = useRef(new Map<ShoppingListId, ShoppingList>())

  useEffect(() => {
    if (id === null) return
    let active = true
    setState(loading(key))
    foodly.shopping.get(id).then(
      (loaded) => {
        const own = newest.current.get(loaded.id)
        const data = own && own.version > loaded.version ? own : loaded
        if (active) setState({ key, status: 'ready', data, error: null })
      },
      (error: unknown) => {
        if (!active) return
        if (isNotFound(error)) setState({ key, status: 'gone', data: null, error: null })
        else setState({ key, status: 'error', data: null, error: toError(error) })
      },
    )
    return () => {
      active = false
    }
  }, [id, key, nonce])

  // Answers to the page's own writes and to the polling; one for a list that is no longer shown is dropped, and so is one that a newer
  // answer has overtaken.
  const put = useCallback((data: ShoppingList) => {
    if (data.version >= (newest.current.get(data.id)?.version ?? 0)) newest.current.set(data.id, data)
    setState((s) =>
      s.data?.id === data.id && data.version >= s.data.version ? { key: s.key, status: 'ready', data, error: null } : s,
    )
  }, [])
  useEffect(() => {
    return foodly.shopping.onListAnswer(put)
  }, [put])
  const markGone = useCallback(
    (goneId: ShoppingListId) =>
      setState((s) => (s.data?.id === goneId ? { key: s.key, status: 'gone', data: null, error: null } : s)),
    [],
  )
  // Deleting answers without the list, and an older answer may still hold the item.
  const dropItem = useCallback((itemId: ShoppingItemId) => setRemoved((ids) => new Set(ids).add(itemId)), [])

  // A 404 on an item: someone else removed it, or the whole list is gone, which only loading it again tells.
  const itemGone = useCallback(
    (listId: ShoppingListId, itemId: ShoppingItemId) => {
      toast.error('Artikel wurde inzwischen entfernt')
      dropItem(itemId)
      foodly.shopping.get(listId).then(put, (e: unknown) => {
        // Any other failure keeps the shown list, which no longer has the item.
        if (isNotFound(e)) markGone(listId)
      })
    },
    [dropItem, put, markGone],
  )

  // The same for a recipe taken off (#888); settles once that is known.
  const recipeGone = useCallback(
    async (listId: ShoppingListId) => {
      try {
        put(await foodly.shopping.get(listId))
      } catch (e) {
        if (isNotFound(e)) return markGone(listId)
      }
      toast.error('Das Rezept steht nicht mehr auf der Liste')
    },
    [put, markGone],
  )

  // The value each item is to get while a request for it runs: ticking again meanwhile sends the last value afterwards,
  // so two requests for one item can't overtake each other.
  const wanted = useRef(new Map<ShoppingItemId, boolean>())
  // The running ticks; each says whether it was saved.
  const saving = useRef(new Map<ShoppingItemId, Promise<boolean>>())
  const saveTick = useCallback(
    async (listId: ShoppingListId, item: Pick<ShoppingItem, 'id' | 'name'>): Promise<boolean> => {
      try {
        let sent: boolean | undefined
        while (sent !== wanted.current.get(item.id)) {
          sent = wanted.current.get(item.id)
          const answer = await foodly.shopping.setChecked(listId, item, sent === true)
          // Otherwise it waits in the offline queue, which shows it from now on (`queued`).
          if (answer) put(answer)
        }
        return true
      } catch (e) {
        if (isNotFound(e)) itemGone(listId, item.id)
        else toast.error(`„${item.name}“ wurde nicht geändert: ${errorMessage(e, 'Speichern fehlgeschlagen')}`)
        return false
      } finally {
        wanted.current.delete(item.id)
        saving.current.delete(item.id)
        setTicks((all) => new Map([...all].filter(([itemId]) => itemId !== item.id)))
      }
    },
    [put, itemGone],
  )
  const setChecked = useCallback(
    (listId: ShoppingListId, item: Pick<ShoppingItem, 'id' | 'name'>, checked: boolean) => {
      setTicks((all) => new Map(all).set(item.id, checked))
      wanted.current.set(item.id, checked)
      if (!saving.current.has(item.id)) saving.current.set(item.id, saveTick(listId, item))
    },
    [saveTick],
  )
  // „Erledigte entfernen“ deletes what the server has ticked, so it must first know every tick shown here.
  const ticksSaved = useCallback(async () => {
    const saved = (await Promise.all(saving.current.values())).every(Boolean)
    return (await foodly.offline.uploadTicks()) && saved
  }, [])
  const queued = useSyncExternalStore(foodly.offline.subscribeTicks, foodly.offline.queuedTicks)

  const shown = state.key === key ? state : loading(key)
  const data = useMemo(() => {
    if (!shown.data) return null
    const items = shown.data.items
      .filter((i) => !removed.has(i.id))
      .map((i) => {
        const checked = ticks.get(i.id) ?? queued.get(i.id)
        return checked === undefined || checked === i.checked
          ? i
          : { ...i, checked, checkedBy: checked ? userId : null }
      })
    return { ...shown.data, items }
  }, [shown.data, ticks, queued, removed, userId])

  return {
    status: shown.status,
    error: shown.error,
    data,
    reload,
    put,
    markGone,
    dropItem,
    itemGone,
    recipeGone,
    setChecked,
    ticksSaved,
  }
}
