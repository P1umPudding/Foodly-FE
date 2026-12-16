// The planner's entries for one period. Unlike useRequest, a refresh of the same period keeps the shown entries until
// the new ones arrive (and keeps them if it fails): group members may have planned meanwhile, so the page refreshes
// whenever it comes back (useOnReturn), and that must not flash the skeleton. Only a new period or a retry after an
// error starts from 'loading'.
import { useCallback, useEffect, useState } from 'react'
import { foodly } from '../api'
import type { MealPlanEntry, MealPlanRange } from '../api/protocol'
import { toError } from '../lib/toError'
import { onAppResume } from '../native/appState'

type PlanState =
  | { key: string; status: 'loading'; data: null; error: null }
  | { key: string; status: 'ready'; data: MealPlanEntry[]; error: null }
  | { key: string; status: 'error'; data: null; error: Error }

const loading = (key: string): PlanState => ({ key, status: 'loading', data: null, error: null })

export function usePlanEntries({ from, to }: MealPlanRange, userId: number | null) {
  const key = `${userId}/${from}/${to}`
  const [state, setState] = useState<PlanState>(() => loading(key))
  const [nonce, setNonce] = useState(0)
  const reload = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    let active = true
    const kept = (s: PlanState) => s.key === key && s.status === 'ready'
    setState((s) => (kept(s) ? s : loading(key)))
    foodly.mealPlan.list({ from, to }).then(
      (data) => {
        if (active) setState({ key, status: 'ready', data, error: null })
      },
      (error: unknown) => {
        if (active) setState((s) => (kept(s) ? s : { key, status: 'error', data: null, error: toError(error) }))
      },
    )
    return () => {
      active = false
    }
  }, [key, from, to, nonce])

  return { ...(state.key === key ? state : loading(key)), reload }
}

// The app back in the foreground (native), the tab visible again, or the network back.
export function useOnReturn(handler: () => void): void {
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') handler()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', handler)
    const offResume = onAppResume(handler)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', handler)
      offResume()
    }
  }, [handler])
}
