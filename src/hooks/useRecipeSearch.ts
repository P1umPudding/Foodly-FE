import { useCallback, useEffect, useRef, useState } from 'react'
import { foodly } from '../api'
import { toError } from '../lib/toError'
import { useNoteListedRecipes } from '../catalog/listedRecipes'
import type { Recipe, RecipeSearchQuery } from '../api/protocol'

type Status = 'loading' | 'ready' | 'error'

export type RecipeSearchResult = {
  recipes: Recipe[]
  status: Status
  error: Error | null
  hasMore: boolean
  loadingMore: boolean
  loadMoreError: Error | null
  loadMore: () => void
  retryLoadMore: () => void
  reload: () => void
}

// Accumulating, cursor-paginated recipe search. useRequest can't drive this — it
// is one-shot and nulls data on every run — so pagination state lives here.
// Changing the query (by value, via its JSON key) resets to page 1.
// A failed next page keeps its cursor and pauses paging until retryLoadMore: the list's
// sentinel calls loadMore again on every re-subscription, so retrying there would loop.
export function useRecipeSearch(query: RecipeSearchQuery): RecipeSearchResult {
  const key = JSON.stringify(query)
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [status, setStatus] = useState<Status>('loading')
  const [error, setError] = useState<Error | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState<Error | null>(null)
  const [nonce, setNonce] = useState(0)
  // Bumped on every query change and on unmount so late responses are dropped.
  const epoch = useRef(0)
  // A page request is running. Two callers (the list's sentinel and its scroll restore) can call loadMore in the
  // same commit, before loadingMore reaches their closures; this keeps that to one request per page.
  const inFlight = useRef(false)
  // Read through a ref: a new callback from the catalog must not restart the search.
  const noteListed = useNoteListedRecipes()
  const noteListedRef = useRef(noteListed)
  noteListedRef.current = noteListed

  useEffect(() => {
    const mine = ++epoch.current
    setStatus('loading')
    setError(null)
    setRecipes([])
    setCursor(null)
    setLoadingMore(false)
    setLoadMoreError(null)
    inFlight.current = false
    foodly
      .searchRecipes(query, 1)
      .then((res) => {
        if (mine !== epoch.current) return
        setRecipes(res.items)
        setCursor(res.cursor)
        setStatus('ready')
        noteListedRef.current(res.items.map((r) => r.id))
      })
      .catch((e: unknown) => {
        if (mine !== epoch.current) return
        setError(toError(e))
        setStatus('error')
      })
    // No setState after unmount: React 18 still reads `window` for it, which throws once a test environment is torn down.
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- epoch is a counter we mean to bump at cleanup; the value it holds by then is irrelevant
      epoch.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- query is tracked by value via key; callers pass a new object each render
  }, [key, nonce])

  const fetchPage = useCallback(
    (page: number) => {
      const mine = epoch.current
      inFlight.current = true
      setLoadingMore(true)
      foodly
        .searchRecipes(query, page)
        .then((res) => {
          if (mine !== epoch.current) return
          setRecipes((prev) => [...prev, ...res.items])
          setCursor(res.cursor)
          noteListedRef.current(res.items.map((r) => r.id))
        })
        .catch((e: unknown) => {
          if (mine === epoch.current) setLoadMoreError(toError(e))
        })
        .finally(() => {
          if (mine !== epoch.current) return
          inFlight.current = false
          setLoadingMore(false)
        })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key tracks query by value; a per-render fetchPage would re-subscribe the sentinel and refire loadMore
    [key],
  )

  const loadMore = useCallback(() => {
    if (cursor === null || loadingMore || loadMoreError !== null || inFlight.current) return
    fetchPage(cursor)
  }, [cursor, loadingMore, loadMoreError, fetchPage])

  // Clearing the error and setting loadingMore in one batch keeps the sentinel's next loadMore a no-op.
  const retryLoadMore = useCallback(() => {
    if (cursor === null || loadingMore || loadMoreError === null || inFlight.current) return
    setLoadMoreError(null)
    fetchPage(cursor)
  }, [cursor, loadingMore, loadMoreError, fetchPage])

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  return {
    recipes,
    status,
    error,
    hasMore: cursor !== null,
    loadingMore,
    loadMoreError,
    loadMore,
    retryLoadMore,
    reload,
  }
}
