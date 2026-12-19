// The planner's REST calls (Backend #658, spec B-P) and the plan rules of the mock: order, positions, moving and
// copying. index.ts picks the branch (`foodly.mealPlan`).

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
} from './protocol'

export const MEALS: readonly Meal[] = ['breakfast', 'lunch', 'dinner']
export const MEAL_PLAN_TEXT_MAX = 120
const MAX_LIST_DAYS = 62
const MAX_COPY_DAYS = 31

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
}

// --- Plan rules for the mock. They mirror the backend's answers (422 UNPROCESSABLE, 404 NOT_FOUND).

// What the rules need of an entry; the mock keeps a recipe id where the wire has the expanded recipe.
export type PlanItem = {
  id: MealPlanEntryId
  groupId: GroupId | null
  date: string
  meal: Meal
  position: number
  text: string | null
}

const unprocessable = (message: string) => new ApiError(message, 422, 'UNPROCESSABLE', true)
export const entryNotFound = () => new ApiError('Meal plan entry not found', 404, 'NOT_FOUND', true)

export function compareEntries(a: PlanItem, b: PlanItem): number {
  return (
    a.date.localeCompare(b.date) ||
    MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal) ||
    a.position - b.position ||
    a.id - b.id
  )
}

function checkedDay(value: string, field: string): Date {
  const day = parseISODate(value)
  if (!day) throw unprocessable(`${field} must be a date YYYY-MM-DD`)
  return day
}

function checkedMeal(meal: Meal): Meal {
  if (!MEALS.includes(meal)) throw unprocessable('meal must be breakfast, lunch or dinner')
  return meal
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

export function inRange<T extends PlanItem>(entries: T[], { from, to }: MealPlanRange): T[] {
  checkedSpan(from, to, MAX_LIST_DAYS)
  return entries.filter((e) => e.date >= from && e.date <= to).sort(compareEntries)
}

// Appended at the end of its meal in its own plan.
function endOf(entries: PlanItem[], groupId: GroupId | null, date: string, meal: Meal, except?: MealPlanEntryId) {
  const same = entries.filter((e) => e.groupId === groupId && e.date === date && e.meal === meal && e.id !== except)
  return same.reduce((max, e) => Math.max(max, e.position + 1), 0)
}

// The plan item of a new entry; the caller adds who created it and the recipe in its own shape.
export function newItem(entries: PlanItem[], id: MealPlanEntryId, input: MealPlanEntryInput) {
  const hasRecipe = input.recipeId !== undefined
  const hasText = input.text !== undefined
  if (hasRecipe === hasText) throw unprocessable('exactly one of recipeId and text is required')
  checkedDay(input.date, 'date')
  const meal = checkedMeal(input.meal)
  const groupId = input.groupId ?? null
  return {
    id,
    groupId,
    date: input.date,
    meal,
    position: endOf(entries, groupId, input.date, meal),
    servings: checkedServings(input.servings, hasText),
    text: hasText ? checkedText(input.text as string) : null,
  }
}

// The changed fields of `entry`; a new day or meal moves it to the end of the target meal.
export function patchedItem<T extends PlanItem & { servings: number | null }>(
  entries: PlanItem[],
  entry: T,
  patch: MealPlanEntryPatch,
): T {
  if (patch.text !== undefined && entry.text === null) throw unprocessable('text only applies to free-text entries')
  const date = patch.date === undefined ? entry.date : (checkedDay(patch.date, 'date'), patch.date)
  const meal = patch.meal === undefined ? entry.meal : checkedMeal(patch.meal)
  const moved = date !== entry.date || meal !== entry.meal
  return {
    ...entry,
    date,
    meal,
    position: moved ? endOf(entries, entry.groupId, date, meal, entry.id) : entry.position,
    servings: patch.servings === undefined ? entry.servings : checkedServings(patch.servings, entry.text !== null),
    text: patch.text === undefined ? entry.text : checkedText(patch.text),
  }
}

// Copies of the plan's entries in from..to, shifted to targetFrom and appended in their order. `keep` drops entries
// the target plan may not hold (rule 4); `nextId` numbers the copies.
export function copiedItems<T extends PlanItem>(
  entries: T[],
  input: MealPlanCopyInput,
  nextId: () => MealPlanEntryId,
  keep: (entry: T) => boolean = () => true,
): { copies: T[]; skipped: number } {
  const { from } = checkedSpan(input.from, input.to, MAX_COPY_DAYS)
  const shift = daysBetween(from, checkedDay(input.targetFrom, 'targetFrom'))
  const groupId = input.groupId ?? null
  const source = entries
    .filter((e) => e.groupId === groupId && e.date >= input.from && e.date <= input.to)
    .sort(compareEntries)
  const kept = source.filter(keep)
  const copies: T[] = []
  for (const entry of kept) {
    const date = localISODate(addDays(parseISODate(entry.date) as Date, shift))
    copies.push({ ...entry, id: nextId(), date, position: endOf([...entries, ...copies], groupId, date, entry.meal) })
  }
  return { copies, skipped: source.length - kept.length }
}
