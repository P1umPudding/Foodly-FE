import { useCallback, useEffect, useRef, useState } from 'react'
import { toError } from '../lib/toError'

type Status = 'loading' | 'ready' | 'error'

export type Page<T> = { items: T[]; cursor: number | null }

export type PagedList<T> = {
  items: T[]
  status: Status
  error: Error | null
  hasMore: boolean
  loadingMore: boolean
  loadMoreError: Error | null
  loadMore: () => void
  retryLoadMore: () => void
  reload: () => void
  // Applies a local edit (a saved row, a deleted one) to the loaded pages without a refetch.
  update: (change: (items: T[]) => T[]) => void
}

// The `useRecipeSearch` pattern for any cursor-paged list (docs/architecture.md §4): pages accumulate, a new `key`
// starts over at page 1, late answers of an older key are dropped, and a failed next page keeps its cursor and pauses
// paging until retryLoadMore (the sentinel calls loadMore again on every re-subscription, so retrying there would loop).
export function usePagedList<T>(
  fetchPage: (page: number) => Promise<Page<T>>,
  key: string,
  // A local edit (rename, delete) can move a row across page borders on the server; a row already shown is not
  // added a second time.
  idOf: (item: T) => unknown,
): PagedList<T> {
  const [items, setItems] = useState<T[]>([])
  const [status, setStatus] = useState<Status>('loading')
  const [error, setError] = useState<Error | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState<Error | null>(null)
  const [nonce, setNonce] = useState(0)
  const epoch = useRef(0)
  const inFlight = useRef(false)
  // Read through a ref: the caller passes a new function every render, only `key` restarts the list.
  const fetchRef = useRef(fetchPage)
  fetchRef.current = fetchPage
  const idOfRef = useRef(idOf)
  idOfRef.current = idOf

  useEffect(() => {
    const mine = ++epoch.current
    setStatus('loading')
    setError(null)
    setItems([])
    setCursor(null)
    setLoadingMore(false)
    setLoadMoreError(null)
    inFlight.current = false
    fetchRef
      .current(1)
      .then((res) => {
        if (mine !== epoch.current) return
        setItems(res.items)
        setCursor(res.cursor)
        setStatus('ready')
      })
      .catch((e: unknown) => {
        if (mine !== epoch.current) return
        setError(toError(e))
        setStatus('error')
      })
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- epoch is a counter we mean to bump at cleanup
      epoch.current++
    }
  }, [key, nonce])

  const loadMore = useCallback(() => {
    if (cursor === null || loadingMore || loadMoreError !== null || inFlight.current) return
    const mine = epoch.current
    inFlight.current = true
    setLoadingMore(true)
    fetchRef
      .current(cursor)
      .then((res) => {
        if (mine !== epoch.current) return
        setItems((prev) => {
          const shown = new Set(prev.map(idOfRef.current))
          return [...prev, ...res.items.filter((item) => !shown.has(idOfRef.current(item)))]
        })
        setCursor(res.cursor)
      })
      .catch((e: unknown) => {
        if (mine === epoch.current) setLoadMoreError(toError(e))
      })
      .finally(() => {
        if (mine !== epoch.current) return
        inFlight.current = false
        setLoadingMore(false)
      })
  }, [cursor, loadingMore, loadMoreError])

  // Clearing the error unpauses paging; the sentinel, still in view, asks for the page again at once.
  const retryLoadMore = useCallback(() => setLoadMoreError(null), [])
  const reload = useCallback(() => setNonce((n) => n + 1), [])
  const update = useCallback((change: (items: T[]) => T[]) => setItems(change), [])

  return {
    items,
    status,
    error,
    hasMore: cursor !== null,
    loadingMore,
    loadMoreError,
    loadMore,
    retryLoadMore,
    reload,
    update,
  }
}
