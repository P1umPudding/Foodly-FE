// The planner's entries for one period and the slots of all the user's plans. Group members may have changed both
// meanwhile, so the pages refresh them whenever they come back.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { foodly } from '../api'
import type { MealPlanEntry, MealPlanRange, MealSlot, MealSlotId } from '../api/protocol'
import { onAppResume } from '../native/appState'
import { withSlotsInOrder } from './slots'
import type { PlanTarget } from './urlState'
import { useKeptRequest } from './useKeptRequest'

export const usePlanEntries = ({ from, to }: MealPlanRange, userId: number | null) =>
  useKeptRequest(`${userId}/${from}/${to}`, () => foodly.mealPlan.list({ from, to }))

// The slots, with their changes (#848). Changes go out one after the other, also past a closed dialog: each order names
// every slot of its plan, so one that overtook another would undo it or be refused.
export function useMealSlots(userId: number | null) {
  const request = useKeptRequest(`${userId}`, () => foodly.mealPlan.slots.list())
  const { data: loaded, change, reload } = request
  const last = useRef<Promise<unknown>>(Promise.resolve())
  const run = useCallback(<T>(send: () => Promise<T>): Promise<T> => {
    const result = last.current.then(send)
    last.current = result.catch(() => {})
    return result
  }, [])

  // The newest order of each plan, laid over the loaded slots until it is saved: a refresh meanwhile still answers the
  // old one. Without it the last order the server took shows again.
  const [unsaved, setUnsaved] = useState<ReadonlyMap<PlanTarget, MealSlotId[]>>(new Map())
  const newest = useRef(new Map<PlanTarget, MealSlotId[]>())
  // Rejects only for the plan's newest order: a later one replaces it anyway.
  const reorder = useCallback(
    async (plan: PlanTarget, ids: MealSlotId[]) => {
      newest.current.set(plan, ids)
      setUnsaved(new Map(newest.current))
      const isNewest = () => newest.current.get(plan) === ids
      try {
        await run(() => foodly.mealPlan.slots.reorder(plan === 'me' ? null : plan, ids))
        change((all) => withSlotsInOrder(all, ids))
      } catch (err) {
        if (isNewest()) throw err
      } finally {
        if (isNewest()) {
          newest.current.delete(plan)
          setUnsaved(new Map(newest.current))
          reload()
        }
      }
    },
    [run, change, reload],
  )
  const data = useMemo(() => loaded && [...unsaved.values()].reduce(withSlotsInOrder, loaded), [loaded, unsaved])
  // `data` is null exactly when the request's is.
  return { ...request, data, run, reorder } as typeof request & { run: typeof run; reorder: typeof reorder }
}

// Someone else changed the slots: an entry names one that isn't among `slots`. Asks once per such slot.
export function useUnknownSlots(entries: MealPlanEntry[] | null, slots: MealSlot[] | null, reload: () => void): void {
  const asked = useRef(new Set<number>())
  useEffect(() => {
    if (!entries || !slots) return
    const known = new Set(slots.map((s) => s.id))
    const missing = entries.flatMap(({ slotId }) =>
      slotId === null || known.has(slotId) || asked.current.has(slotId) ? [] : [slotId],
    )
    if (missing.length === 0) return
    missing.forEach((id) => asked.current.add(id))
    reload()
  }, [entries, slots, reload])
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
