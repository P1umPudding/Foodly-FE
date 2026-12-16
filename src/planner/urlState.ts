// The planner's state in the URL, `?view=week|month&date=YYYY-MM-DD&plan=all|me|<groupId>`, so Back and shared links
// (the „Eingeplant“ toast's „Ansehen“) land on the same view. There is no day view (Daniel, 16.12.).

import type { GroupId, MealPlanEntry } from '../api/protocol'
import { localISODate, parseISODate } from './dates'

export type PlannerView = 'week' | 'month'
export type PlanFilter = 'all' | 'me' | GroupId
// `date` is any day of the shown period, kept as the user gave it (the week is the one that contains it).
export type PlannerState = { view: PlannerView; date: Date; plan: PlanFilter }

// Missing or invalid values fall back to the week, today and every plan. Whether a group id is one of the user's
// groups is only known once they are loaded (effectivePlan).
export function parsePlannerState(params: URLSearchParams, today: Date): PlannerState {
  const view = params.get('view') === 'month' ? 'month' : 'week'
  const date = parseISODate(params.get('date') ?? '') ?? today
  return { view, date, plan: parsePlan(params.get('plan')) }
}

function parsePlan(value: string | null): PlanFilter {
  if (value === 'me') return 'me'
  if (value !== null && /^[1-9]\d{0,15}$/.test(value)) return Number(value)
  return 'all'
}

// `plan=all` is the default and stays out of the URL.
export function plannerSearch({ view, date, plan }: PlannerState): string {
  const params = new URLSearchParams({ view, date: localISODate(date) })
  if (plan !== 'all') params.set('plan', String(plan))
  return `?${params.toString()}`
}

// A group the user isn't in (any more) shows every plan, like any other invalid value.
export function effectivePlan(plan: PlanFilter, groupIds: GroupId[] | null): PlanFilter {
  return typeof plan === 'number' && groupIds !== null && !groupIds.includes(plan) ? 'all' : plan
}

// The plan filter works in the FE, so the page needs one request per period (spec „Daten je Ansicht“).
export function filterEntries(entries: MealPlanEntry[], plan: PlanFilter): MealPlanEntry[] {
  if (plan === 'all') return entries
  if (plan === 'me') return entries.filter((e) => e.groupId === null)
  return entries.filter((e) => e.groupId === plan)
}
