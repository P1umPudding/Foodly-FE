// One shopping list. A 404 is its own state, `gone` (deleted, or the user left the group), not an error to retry.
import { useCallback, useEffect, useState } from 'react'
import { ApiError, foodly } from '../api'
import type { ShoppingList, ShoppingListId } from '../api/protocol'
import { toError } from '../lib/toError'

type ListState = { key: string } & (
  | { status: 'loading' | 'gone'; data: null; error: null }
  | { status: 'ready'; data: ShoppingList; error: null }
  | { status: 'error'; data: null; error: Error }
)

const loading = (key: string): ListState => ({ key, status: 'loading', data: null, error: null })

// `id` null: no list to load (none chosen yet), which stays 'loading'.
export function useShoppingList(id: ShoppingListId | null, userId: number | null) {
  const key = `${userId}/${id}`
  const [state, setState] = useState<ListState>(() => loading(key))
  const [nonce, setNonce] = useState(0)
  const reload = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    if (id === null) return
    let active = true
    setState(loading(key))
    foodly.shopping.get(id).then(
      (data) => {
        if (active) setState({ key, status: 'ready', data, error: null })
      },
      (error: unknown) => {
        if (!active) return
        if (error instanceof ApiError && error.status === 404)
          setState({ key, status: 'gone', data: null, error: null })
        else setState({ key, status: 'error', data: null, error: toError(error) })
      },
    )
    return () => {
      active = false
    }
  }, [id, key, nonce])

  // Answers of the page's own writes; one for a list that is no longer shown is dropped.
  const put = useCallback(
    (data: ShoppingList) =>
      setState((s) => (s.data?.id === data.id ? { key: s.key, status: 'ready', data, error: null } : s)),
    [],
  )
  const markGone = useCallback(
    (goneId: ShoppingListId) =>
      setState((s) => (s.data?.id === goneId ? { key: s.key, status: 'gone', data: null, error: null } : s)),
    [],
  )
  return { ...(state.key === key ? state : loading(key)), reload, put, markGone }
}
