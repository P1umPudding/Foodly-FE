// Others' changes to the open list (#825): asks for a newer version every 5 s while the page is visible, at once when it
// comes back. The backend answers 304 to a known version, so an unchanged list costs next to nothing and renders
// nothing. Failures stay silent and only widen the gap; the list on screen stays.
import { useCallback, useEffect, useRef } from 'react'
import { ApiError, foodly } from '../api'
import type { ShoppingList } from '../api/protocol'
import { SHOPPING_UNCHANGED } from '../api/shopping'
import { useOnReturn } from '../planner/usePlanEntries'

export const POLL_MS = 5_000
const POLL_MAX_MS = 60_000
// A request the system froze in the background may never settle; it must not end the polling.
const ANSWER_TIMEOUT_MS = 20_000

const withTimeout = <T>(request: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Zeitüberschreitung')), ANSWER_TIMEOUT_MS)
  })
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer))
}

export function useListPolling(
  /** The shown list; null pauses (loading, failed, gone). */
  list: Pick<ShoppingList, 'id' | 'version'> | null,
  onNewer: (list: ShoppingList) => void,
  onGone: (id: number) => void,
): void {
  const id = list?.id ?? null
  const version = useRef(0)
  useEffect(() => {
    version.current = list?.version ?? 0
  }, [list?.version, id])

  // Set while a list is polled: asks now, or right after the running request.
  const askNow = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (id === null) return
    let active = true
    let running = false
    let again = false
    let failures = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void ask(), Math.min(POLL_MS * 2 ** Math.max(0, failures - 1), POLL_MAX_MS))
    }
    const ask = async () => {
      // Hidden: no new timer either, coming back asks (useOnReturn).
      if (document.visibilityState === 'hidden') return
      if (running) {
        again = true
        return
      }
      running = true
      clearTimeout(timer)
      try {
        const answer = await withTimeout(foodly.shopping.get(id, version.current))
        if (!active) return
        failures = 0
        if (answer !== SHOPPING_UNCHANGED) onNewer(answer)
      } catch (e) {
        if (!active) return
        if (e instanceof ApiError && e.status === 404) return onGone(id)
        failures++
      } finally {
        running = false
      }
      if (again) {
        again = false
        void ask()
      } else schedule()
    }

    askNow.current = () => {
      failures = 0
      void ask()
    }
    schedule()
    return () => {
      active = false
      clearTimeout(timer)
      askNow.current = null
    }
  }, [id, onNewer, onGone])

  useOnReturn(useCallback(() => askNow.current?.(), []))
}
