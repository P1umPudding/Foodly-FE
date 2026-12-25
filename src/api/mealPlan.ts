// The planner's REST calls (Backend #658, spec B-P; slots: Backend #841 to #843) and the plan rules of the mock: order,
// positions, moving, copying and the slots. index.ts picks the branch (`foodly.mealPlan`).

import { ApiError } from './http'
import { rest } from './rest'
import { addDays, daysBetween, localISODate, parseISODate } from '../planner/dates'
import type {
  GroupId,
  Meal,
  MealPlanCopyInput,
  MealPlanCopyResult,
  MealPlanEntry,
  MealPlanEntryId,
  MealPlanEntryInput,
  MealPlanEntryPatch,
  MealPlanRange,
  MealSlot,
  MealSlotId,
  MealSlotInput,
  MealSlotPatch,
  MealSlotRemoval,
} from './protocol'

export const MEALS: readonly Meal[] = ['breakfast', 'lunch', 'dinner']
export const MEAL_PLAN_TEXT_MAX = 120
const MAX_LIST_DAYS = 62
const MAX_COPY_DAYS = 31
export const MEAL_SLOTS_MAX = 12
export const MEAL_SLOT_NAME_MAX = 30

export const mealPlanRest = {
  list: ({ from, to }: MealPlanRange): Promise<MealPlanEntry[]> =>
    rest
      .get<{ data: MealPlanEntry[] }>(`/meal-plan?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .then((res) => res.data),
  create: (input: MealPlanEntryInput): Promise<MealPlanEntry> => rest.post<MealPlanEntry>('/meal-plan/entries', input),
  update: (id: MealPlanEntryId, patch: MealPlanEntryPatch): Promise<MealPlanEntry> =>
    rest.patch<MealPlanEntry>(`/meal-plan/entries/${id}`, patch),
  remove: (id: MealPlanEntryId): Promise<void> => rest.del(`/meal-plan/entries/${id}`),
  copy: (input: MealPlanCopyInput): Promise<MealPlanCopyResult> =>
    rest.post<MealPlanCopyResult>('/meal-plan/copy', input),
  slots: {
    list: (): Promise<MealSlot[]> => rest.get<{ data: MealSlot[] }>('/meal-plan/slots').then((res) => res.data),
    create: (input: MealSlotInput): Promise<MealSlot> => rest.post<MealSlot>('/meal-plan/slots', input),
    update: (id: MealSlotId, patch: MealSlotPatch): Promise<MealSlot> =>
      rest.patch<MealSlot>(`/meal-plan/slots/${id}`, patch),
    reorder: (groupId: GroupId | null, ids: MealSlotId[]): Promise<MealSlot[]> =>
      rest
        .put<{ data: MealSlot[] }>('/meal-plan/slots/order', { ...(groupId !== null && { groupId }), ids })
        .then((res) => res.data),
    remove: (id: MealSlotId, removal?: MealSlotRemoval): Promise<void> => {
      const query = !removal ? '' : 'moveTo' in removal ? `?moveTo=${removal.moveTo}` : `?entries=${removal.entries}`
      return rest.del(`/meal-plan/slots/${id}${query}`)
    },
  },
}

// --- Plan rules for the mock. They mirror the backend's answers (404 NOT_FOUND, 422 UNPROCESSABLE and the codes below).

// What the rules need of an entry; the mock keeps a recipe id where the wire has the expanded recipe.
export type PlanItem = {
  id: MealPlanEntryId
  groupId: GroupId | null
  date: string
  slotId: MealSlotId | null
  meal: Meal
  position: number
  text: string | null
}
// `standardMeal` stays on the server: the slot stands for this meal in apps from before the slots.
export type SlotItem = Omit<MealSlot, 'entryCount'> & { standardMeal: Meal | null }

const unprocessable = (message: string) => new ApiError(message, 422, 'UNPROCESSABLE', true)
export const entryNotFound = () => new ApiError('Meal plan entry not found', 404, 'NOT_FOUND', true)
export const slotNotFound = () => new ApiError('Meal slot not found', 404, 'NOT_FOUND', true)
const slotNotInPlan = (field: string) =>
  new ApiError(`${field}: not a slot of this plan`, 422, 'SLOT_NOT_IN_PLAN', true)
const conflict = (code: string, message: string) => new ApiError(message, 409, code, true)

// By day, slot (without one last), position.
export function compareEntries(slots: SlotItem[]): (a: PlanItem, b: PlanItem) => number {
  const at = new Map<MealSlotId | null, number>(slots.map((s) => [s.id, s.position]))
  const slotAt = (e: PlanItem) => at.get(e.slotId) ?? MEAL_SLOTS_MAX
  return (a, b) => a.date.localeCompare(b.date) || slotAt(a) - slotAt(b) || a.position - b.position || a.id - b.id
}

export const compareSlots = (a: SlotItem, b: SlotItem) =>
  (a.groupId ?? 0) - (b.groupId ?? 0) || a.position - b.position || a.id - b.id

const slotsOf = (slots: SlotItem[], groupId: GroupId | null) =>
  slots.filter((s) => s.groupId === groupId).sort(compareSlots)

// The slots a new plan starts with.
export function standardSlots(groupId: GroupId | null, nextId: () => MealSlotId): SlotItem[] {
  const slot = (standardMeal: Meal, name: string, icon: string, color: string) => ({ name, icon, color, standardMeal })
  return [
    slot('breakfast', 'Frühstück', 'lucide:coffee', '#f59e0b'),
    slot('lunch', 'Mittag', 'lucide:sun', '#10b981'),
    slot('dinner', 'Abend', 'lucide:moon', '#7c3aed'),
  ].map((s, position) => ({ id: nextId(), groupId, position, time: null, defaultServings: null, ...s }))
}

function checkedDay(value: string, field: string): Date {
  const day = parseISODate(value)
  if (!day) throw unprocessable(`${field} must be a date YYYY-MM-DD`)
  return day
}

// The `meal` older apps see for an entry in slot `id`: its own, else that of the nearest standard slot before it.
function mealOfSlot(planSlots: SlotItem[], id: MealSlotId, field: string): Meal {
  const at = planSlots.findIndex((s) => s.id === id)
  if (at < 0) throw slotNotInPlan(field)
  const before = planSlots
    .slice(0, at + 1)
    .reverse()
    .find((s) => s.standardMeal !== null)
  return before?.standardMeal ?? (planSlots.some((s) => s.standardMeal !== null) ? 'breakfast' : 'dinner')
}

export function checkedText(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length < 1 || trimmed.length > MEAL_PLAN_TEXT_MAX)
    throw unprocessable(`text must be 1 to ${MEAL_PLAN_TEXT_MAX} characters`)
  return trimmed
}

// Only recipe entries have servings. The backend stores them as NUMERIC(6,2): 0.01–9999.99 after rounding half away
// from zero. Shifting the decimal point in the string keeps halves like 1.005 exact (1.005 * 100 is 100.49999…).
function checkedServings(servings: number | null | undefined, isText: boolean): number | null {
  if (servings === undefined || servings === null) return null
  if (isText) throw unprocessable('servings: only recipe entries have servings')
  const rounded = Number(`${Math.round(Number(`${servings}e2`))}e-2`)
  if (!Number.isFinite(rounded) || rounded < 0.01 || rounded > 9999.99)
    throw unprocessable('servings must be greater than 0 and at most 9999.99 (two decimals)')
  return rounded
}

// Both days inclusive.
function checkedSpan(from: string, to: string, maxDays: number): { from: Date; days: number } {
  const start = checkedDay(from, 'from')
  const days = daysBetween(start, checkedDay(to, 'to')) + 1
  if (days < 1 || days > maxDays) throw unprocessable(`from..to must span 1 to ${maxDays} days`)
  return { from: start, days }
}

export function inRange<T extends PlanItem>(entries: T[], slots: SlotItem[], { from, to }: MealPlanRange): T[] {
  checkedSpan(from, to, MAX_LIST_DAYS)
  return entries.filter((e) => e.date >= from && e.date <= to).sort(compareEntries(slots))
}

// Appended at the end of its slot (or of the entries without one) in its own plan.
function endOf(
  entries: PlanItem[],
  { groupId, date, slotId }: Pick<PlanItem, 'groupId' | 'date' | 'slotId'>,
  except?: MealPlanEntryId,
) {
  const same = entries.filter((e) => e.groupId === groupId && e.date === date && e.slotId === slotId && e.id !== except)
  return same.reduce((max, e) => Math.max(max, e.position + 1), 0)
}

// The plan item of a new entry; the caller adds who created it and the recipe in its own shape.
export function newItem(entries: PlanItem[], slots: SlotItem[], id: MealPlanEntryId, input: MealPlanEntryInput) {
  const hasRecipe = input.recipeId !== undefined
  const hasText = input.text !== undefined
  if (hasRecipe === hasText) throw unprocessable('exactly one of recipeId and text is required')
  checkedDay(input.date, 'date')
  if (input.slotId === undefined) throw unprocessable('an entry needs a slotId (null for none)')
  const { date, slotId } = input
  const groupId = input.groupId ?? null
  return {
    id,
    groupId,
    date,
    slotId,
    meal: slotId === null ? ('dinner' as const) : mealOfSlot(slotsOf(slots, groupId), slotId, 'slotId'),
    position: endOf(entries, { groupId, date, slotId }),
    servings: checkedServings(input.servings, hasText),
    text: hasText ? checkedText(input.text as string) : null,
  }
}

// The changed fields of `entry`; a new day or slot moves it to the end of the target slot.
export function patchedItem<T extends PlanItem & { servings: number | null }>(
  entries: PlanItem[],
  slots: SlotItem[],
  entry: T,
  patch: MealPlanEntryPatch,
): T {
  if (patch.text !== undefined && entry.text === null) throw unprocessable('text only applies to free-text entries')
  const date = patch.date === undefined ? entry.date : (checkedDay(patch.date, 'date'), patch.date)
  const slotId = patch.slotId === undefined ? entry.slotId : patch.slotId
  const moved = date !== entry.date || slotId !== entry.slotId
  return {
    ...entry,
    date,
    slotId,
    // Only a named slot sets the meal; out of its slot the entry keeps the one it had.
    meal: patch.slotId ? mealOfSlot(slotsOf(slots, entry.groupId), patch.slotId, 'slotId') : entry.meal,
    position: moved ? endOf(entries, { groupId: entry.groupId, date, slotId }, entry.id) : entry.position,
    servings: patch.servings === undefined ? entry.servings : checkedServings(patch.servings, entry.text !== null),
    text: patch.text === undefined ? entry.text : checkedText(patch.text),
  }
}

// Copies of the plan's entries in from..to, shifted to targetFrom and appended in their order, into the same plan or
// `input.target`. `keep` drops entries the target plan may not hold (rule 4); `nextId` numbers the copies.
export function copiedItems<T extends PlanItem>(
  entries: T[],
  slots: SlotItem[],
  input: MealPlanCopyInput,
  nextId: () => MealPlanEntryId,
  keep: (entry: T) => boolean = () => true,
): { copies: T[]; skipped: number } {
  const { from, days } = checkedSpan(input.from, input.to, MAX_COPY_DAYS)
  const targetStart = checkedDay(input.targetFrom, 'targetFrom')
  const shift = daysBetween(from, targetStart)
  const groupId = input.groupId ?? null
  const targetGroupId = input.target ? input.target.groupId : groupId
  const targetSlots = slotsOf(slots, targetGroupId)
  const source = entries
    .filter((e) => e.groupId === groupId && e.date >= input.from && e.date <= input.to)
    .sort(compareEntries(slots))
  const assigned = checkedAssignments(input, source, targetSlots, localISODate(addDays(targetStart, days - 1)))
  const kept = source.filter(keep)
  const copies: T[] = []
  for (const entry of kept) {
    const { date, slotId } = assigned.get(entry.id) ?? {
      date: localISODate(addDays(parseISODate(entry.date) as Date, shift)),
      slotId: targetGroupId === groupId ? entry.slotId : slotOfSameName(slots, entry.slotId, targetSlots),
    }
    const place = { groupId: targetGroupId, date, slotId }
    copies.push({
      ...entry,
      ...place,
      id: nextId(),
      meal: slotId === null ? entry.meal : mealOfSlot(targetSlots, slotId, 'assignments.slotId'),
      position: endOf([...entries, ...copies], place),
    })
  }
  return { copies: copies.sort(compareEntries(slots)), skipped: source.length - kept.length }
}

function checkedAssignments(input: MealPlanCopyInput, source: PlanItem[], targetSlots: SlotItem[], targetTo: string) {
  const assigned = new Map<MealPlanEntryId, { date: string; slotId: MealSlotId | null }>()
  for (const { entryId, date, slotId } of input.assignments ?? []) {
    checkedDay(date, 'assignments.date')
    if (date < input.targetFrom || date > targetTo) throw unprocessable('assignments.date must be in the target range')
    if (assigned.has(entryId)) throw unprocessable('assignments.entryId must not repeat')
    if (slotId !== null && !targetSlots.some((s) => s.id === slotId)) throw slotNotInPlan('assignments.slotId')
    if (!source.some((e) => e.id === entryId))
      throw unprocessable('assignments.entryId must be an entry of the copied range')
    assigned.set(entryId, { date, slotId })
  }
  return assigned
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function slotOfSameName(slots: SlotItem[], id: MealSlotId | null, others: SlotItem[]): MealSlotId | null {
  const slot = slots.find((s) => s.id === id)
  return (slot && others.find((o) => sameName(o.name, slot.name))?.id) ?? null
}

// --- The slots of a plan. Each change answers all slots, positions included.

// The fields named in `input`, checked and as the backend stores them.
function checkedSlotFields(input: MealSlotPatch) {
  const { name, icon, color, time, defaultServings } = input
  const trimmed = name?.trim()
  if (trimmed !== undefined && (trimmed === '' || [...trimmed].length > MEAL_SLOT_NAME_MAX))
    throw unprocessable(`name must be 1 to ${MEAL_SLOT_NAME_MAX} characters`)
  if (icon !== undefined && !/^(lucide|tabler|fluent):[a-z0-9-]{1,64}$/.test(icon))
    throw unprocessable('icon must be an icon reference like lucide:coffee')
  if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) throw unprocessable('color must be #rrggbb')
  if (typeof time === 'string' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw unprocessable('time must be HH:MM')
  return {
    ...(trimmed !== undefined && { name: trimmed }),
    ...(icon !== undefined && { icon }),
    ...(color !== undefined && { color: color.toLowerCase() }),
    ...(time !== undefined && { time }),
    ...(defaultServings !== undefined && { defaultServings: checkedServings(defaultServings, false) }),
  }
}

function checkNameFree(planSlots: SlotItem[], name: string, except?: MealSlotId) {
  if (planSlots.some((s) => s.id !== except && sameName(s.name, name)))
    throw conflict('SLOT_NAME_TAKEN', 'another slot of this plan has this name')
}

const inOrder = (slots: SlotItem[], ids: MealSlotId[]): SlotItem[] =>
  slots.map((s) => (ids.includes(s.id) ? { ...s, position: ids.indexOf(s.id) } : s))

// Slot `id` before the first one with a later time, else at the end. After that the order set by hand counts.
function byTime(planSlots: SlotItem[], id: MealSlotId, time: string): MealSlotId[] {
  const others = planSlots.filter((s) => s.id !== id)
  const later = others.findIndex((s) => s.time !== null && s.time > time)
  const ids = others.map((s) => s.id)
  ids.splice(later < 0 ? ids.length : later, 0, id)
  return ids
}

export function withNewSlot(slots: SlotItem[], id: MealSlotId, input: MealSlotInput): SlotItem[] {
  const { name, icon, color } = input
  const fields = { time: null, defaultServings: null, name, icon, color, ...checkedSlotFields(input) }
  const groupId = input.groupId ?? null
  const planSlots = slotsOf(slots, groupId)
  if (planSlots.length >= MEAL_SLOTS_MAX) throw conflict('TOO_MANY_SLOTS', `a plan has at most ${MEAL_SLOTS_MAX} slots`)
  checkNameFree(planSlots, fields.name)
  const slot = { id, groupId, position: planSlots.length, standardMeal: null, ...fields }
  return inOrder(
    [...slots, slot],
    slot.time === null ? [...planSlots.map((s) => s.id), id] : byTime(planSlots, id, slot.time),
  )
}

export function withPatchedSlot(slots: SlotItem[], slot: SlotItem, patch: MealSlotPatch): SlotItem[] {
  const fields = checkedSlotFields(patch)
  const planSlots = slotsOf(slots, slot.groupId)
  if (fields.name !== undefined) checkNameFree(planSlots, fields.name, slot.id)
  const all = slots.map((s) => (s.id === slot.id ? { ...s, ...fields } : s))
  return fields.time && fields.time !== slot.time ? inOrder(all, byTime(planSlots, slot.id, fields.time)) : all
}

export function withSlotOrder(slots: SlotItem[], groupId: GroupId | null, ids: MealSlotId[]): SlotItem[] {
  const planSlots = slotsOf(slots, groupId)
  if (ids.length !== planSlots.length || !planSlots.every((s) => ids.includes(s.id)))
    throw conflict('SLOTS_CHANGED', 'ids must be exactly the slots of the plan')
  return inOrder(slots, ids)
}

export function withoutSlot<T extends PlanItem>(
  slots: SlotItem[],
  entries: T[],
  slot: SlotItem,
  removal?: MealSlotRemoval,
): { slots: SlotItem[]; entries: T[] } {
  const moveTo = removal && 'moveTo' in removal ? removal.moveTo : undefined
  if (moveTo === slot.id) throw unprocessable('moveTo must be another slot')
  const planSlots = slotsOf(slots, slot.groupId)
  if (planSlots.length === 1) throw conflict('LAST_SLOT', 'a plan keeps at least one slot')
  const own = entries.filter((e) => e.slotId === slot.id).sort(compareEntries(slots))
  const others = entries.filter((e) => e.slotId !== slot.id)
  if (moveTo !== undefined) {
    const meal = mealOfSlot(planSlots, moveTo, 'moveTo')
    // One after the other, so each lands behind the one before.
    for (const entry of own)
      others.push({ ...entry, slotId: moveTo, meal, position: endOf(others, { ...entry, slotId: moveTo }) })
  } else if (!removal && own.length > 0)
    throw conflict('SLOT_NOT_EMPTY', 'the slot has entries: move them (moveTo) or delete them (entries=delete)')
  return { slots: slots.filter((s) => s.id !== slot.id), entries: others }
}
