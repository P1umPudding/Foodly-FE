// Plan entries grouped for display: the period's days in order, each with the rows of the plan's slots.
import type { MealPlanEntry } from '../api/protocol'
import { addDays, daysBetween, localISODate } from './dates'
import { isInRow, LOOSE_ROW, type SlotRow } from './slots'

export type PlanDay = { date: Date; iso: string; rows: { row: SlotRow; entries: MealPlanEntry[] }[] }

// In a row entries go by position, the plans that share it mixed; else they keep the server's order. Every day has the same rows; the one without a slot
// only if a day needs it.
export function groupByDayAndSlot(entries: MealPlanEntry[], rows: SlotRow[], from: Date, to: Date): PlanDay[] {
  const loose = entries.filter((e) => !rows.some((row) => isInRow(row, e)))
  const all = loose.length > 0 ? [...rows, LOOSE_ROW] : rows
  return Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => {
    const date = addDays(from, i)
    const iso = localISODate(date)
    const of = (row: SlotRow) =>
      (row === LOOSE_ROW ? loose : entries.filter((e) => isInRow(row, e)))
        .filter((e) => e.date === iso)
        .sort((a, b) => a.position - b.position)
    return { date, iso, rows: all.map((row) => ({ row, entries: of(row) })) }
  })
}
