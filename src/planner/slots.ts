// The planer's rows: the slots of the shown plans (#845). With several plans, slots of the same name share a row (spec
// #778, Q3); look and order come from the first plan that has it, the user's own before the groups.
import type { GroupId, MealPlanEntry, MealPlanEntryId, MealSlot, MealSlotId } from '../api/protocol'
import { addDays, localISODate, parseISODate } from './dates'
import type { PlanSelection, PlanTarget } from './urlState'

export type SlotLook = Pick<MealSlot, 'icon' | 'color' | 'time'>
export type SlotRow = { key: string; name: string; look: SlotLook | null; slots: MealSlot[] }

const nameKey = (name: string) => name.toLowerCase()
const planOf = (slot: MealSlot): PlanTarget => slot.groupId ?? 'me'

// `slots` as the server sends them: plan by plan, each in its order.
export const slotsOfPlan = (slots: MealSlot[], plan: PlanTarget) => slots.filter((s) => planOf(s) === plan)

// One plan's slots in the order of `ids`; everything else keeps its place.
export function withSlotsInOrder(slots: MealSlot[], ids: MealSlotId[]): MealSlot[] {
  const queue = ids.flatMap((id) => slots.filter((s) => s.id === id))
  const moved = new Set(queue)
  return slots.map((s) => (moved.has(s) ? (queue.shift() as MealSlot) : s))
}

// „16:00“ → „~16 Uhr“, „08:30“ → „~8:30 Uhr“ (#850).
export function slotTimeText(time: string): string {
  const [hour, minute] = time.split(':')
  return `~${Number(hour)}${minute === '00' ? '' : `:${minute}`} Uhr`
}

export const slotNamed = (slots: MealSlot[], name: string) => slots.find((s) => nameKey(s.name) === nameKey(name))

// Where a copy into `plan` puts `entry` by itself, like the backend: the slot of the same name, else none (#852).
export function slotInPlan(entry: MealPlanEntry, slots: MealSlot[], plan: PlanTarget): MealSlot | null {
  const own = slots.find((s) => s.id === entry.slotId)
  return (own && slotNamed(slotsOfPlan(slots, plan), own.name)) ?? null
}

// Whether every slot of one plan has its namesake in the other; then nothing needs assigning (#853).
export function sameSlotNames(slots: MealSlot[], a: PlanTarget, b: PlanTarget): boolean {
  const namesOf = (plan: PlanTarget) => new Set(slotsOfPlan(slots, plan).map((s) => nameKey(s.name)))
  const [one, other] = [namesOf(a), namesOf(b)]
  return one.size === other.size && [...one].every((name) => other.has(name))
}

// Where the copied entries go in the target week: at first the same weekday and `slotInPlan`.
export type Place = { date: string; slotId: MealSlotId | null }
export type Places = ReadonlyMap<MealPlanEntryId, Place>
export function defaultPlaces(entries: MealPlanEntry[], slots: MealSlot[], plan: PlanTarget, shift: number): Places {
  return new Map(
    entries.map((e) => [
      e.id,
      {
        date: localISODate(addDays(parseISODate(e.date) as Date, shift)),
        slotId: slotInPlan(e, slots, plan)?.id ?? null,
      },
    ]),
  )
}

// `groupIds`: the groups in the user's order, for „Alle“.
export function slotRows(slots: MealSlot[], plans: PlanSelection, groupIds: GroupId[]): SlotRow[] {
  const order = plans === 'all' ? [...new Set<PlanTarget>(['me', ...groupIds, ...slots.map(planOf)])] : plans
  const rows = new Map<string, SlotRow>()
  for (const slot of order.flatMap((plan) => slotsOfPlan(slots, plan))) {
    const key = nameKey(slot.name)
    const row = rows.get(key)
    if (row) row.slots.push(slot)
    else rows.set(key, { key, name: slot.name, look: slot, slots: [slot] })
  }
  return [...rows.values()]
}

// „Überlegungen“ (#847): entries without a slot, and until the slots are loaded again also those of an unknown one. The
// last row, only where there are any.
export const LOOSE_ROW: SlotRow = { key: '', name: 'Überlegungen', look: null, slots: [] }

export const isInRow = (row: SlotRow, entry: MealPlanEntry) => row.slots.some((s) => s.id === entry.slotId)

// The plan a new entry in `row` goes to: the preset one, unless only other plans have this slot.
export const planForRow = (row: SlotRow, preset: PlanTarget): PlanTarget =>
  row.slots.length === 0 || row.slots.some((s) => planOf(s) === preset) ? preset : planOf(row.slots[0])
