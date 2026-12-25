// The planner's entries for one period and the slots of all the user's plans. Group members may have changed both
// meanwhile, so the pages refresh them whenever they come back.
import { useEffect, useRef } from 'react'
import { foodly } from '../api'
import type { MealPlanEntry, MealPlanRange, MealSlot } from '../api/protocol'
import { onAppResume } from '../native/appState'
import { useKeptRequest } from './useKeptRequest'

export const usePlanEntries = ({ from, to }: MealPlanRange, userId: number | null) =>
  useKeptRequest(`${userId}/${from}/${to}`, () => foodly.mealPlan.list({ from, to }))

export const useMealSlots = (userId: number | null) => useKeptRequest(`${userId}`, () => foodly.mealPlan.slots.list())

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
