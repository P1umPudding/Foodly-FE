// Every list of the user for the overview (side column, phone sheet). What the page changes or loads itself goes in by
// `put` and `drop`, so a rename or a new list shows without another request.
import { useCallback, useEffect, useState } from 'react'
import { foodly } from '../api'
import type { ShoppingList, ShoppingListId, ShoppingListSummary, UserId } from '../api/protocol'
import { toError } from '../lib/toError'
import { toSummary, withSummary } from './lists'

type ListsState = { key: UserId | null } & (
  | { status: 'loading'; data: null; error: null }
  | { status: 'ready'; data: ShoppingListSummary[]; error: null }
  | { status: 'error'; data: null; error: Error }
)

export function useShoppingLists(userId: UserId | null) {
  const [state, setState] = useState<ListsState>({ key: userId, status: 'loading', data: null, error: null })
  const [nonce, setNonce] = useState(0)
  const reload = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    let active = true
    setState({ key: userId, status: 'loading', data: null, error: null })
    foodly.shopping.lists().then(
      (data) => {
        if (active) setState({ key: userId, status: 'ready', data, error: null })
      },
      (error: unknown) => {
        if (active) setState({ key: userId, status: 'error', data: null, error: toError(error) })
      },
    )
    return () => {
      active = false
    }
  }, [userId, nonce])

  const change = useCallback(
    (next: (lists: ShoppingListSummary[]) => ShoppingListSummary[]) =>
      setState((s) => (s.status === 'ready' ? { ...s, data: next(s.data) } : s)),
    [],
  )
  const put = useCallback((list: ShoppingList) => change((lists) => withSummary(lists, toSummary(list))), [change])
  const drop = useCallback((id: ShoppingListId) => change((lists) => lists.filter((l) => l.id !== id)), [change])

  const shown: ListsState = state.key === userId ? state : { key: userId, status: 'loading', data: null, error: null }
  return { ...shown, reload, put, drop }
}
