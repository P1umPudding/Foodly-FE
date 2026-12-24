// The planner's state in the URL, `?view=week|month&date=YYYY-MM-DD&plan=all|<plans>`, where
// the plans are `me` and group ids, comma-separated (#900), so Back and shared links
// (the „Eingeplant“ toast's „Ansehen“) land on the same view. There is no day view (Daniel, 16.12.).

import type { GroupId, MealPlanEntry } from '../api/protocol'
import { localISODate, parseISODate } from './dates'

export type PlannerView = 'week' | 'month'
// One plan: the user's own or a group's.
export type PlanTarget = 'me' | GroupId
// What the planner shows: every plan, or at least one chosen plan.
export type PlanSelection = 'all' | PlanTarget[]
// `date` is any day of the shown period, kept as the user gave it (the week is the one that contains it).
export type PlannerState = { view: PlannerView; date: Date; plans: PlanSelection }

// Missing or invalid values fall back to the week, today and every plan. Whether a group id is one of the user's
// groups is only known once they are loaded (effectivePlans).
export function parsePlannerState(params: URLSearchParams, today: Date): PlannerState {
  const view = params.get('view') === 'month' ? 'month' : 'week'
  const date = parseISODate(params.get('date') ?? '') ?? today
  return { view, date, plans: parsePlans(params.get('plan')) }
}

function parsePlans(value: string | null): PlanSelection {
  const plans = (value ?? '').split(',').flatMap((v): PlanTarget[] => {
    if (v === 'me') return ['me']
    return /^[1-9]\d{0,15}$/.test(v) ? [Number(v)] : []
  })
  return plans.length > 0 ? [...new Set(plans)] : 'all'
}

// `plan=all` is the default and stays out of the URL.
export function plannerSearch({ view, date, plans }: PlannerState): string {
  const params = new URLSearchParams({ view, date: localISODate(date) })
  if (plans !== 'all') params.set('plan', plans.join(','))
  return `?${params.toString()}`
}

// The selection as shown: „Ich“ first, then the groups in the user's order, without groups the user isn't in (any
// more). Nothing left, or every plan chosen one by one, is „Alle“. Without groups „Ich“ stays a choice of its own.
export function effectivePlans(selection: PlanSelection, groupIds: GroupId[] | null): PlanSelection {
  if (selection === 'all' || groupIds === null) return selection
  const every: PlanTarget[] = ['me', ...groupIds]
  const known = every.filter((p) => selection.includes(p))
  return known.length === 0 || (groupIds.length > 0 && known.length === every.length) ? 'all' : known
}

// „Alle“ gives way to the plan switched on; switching off the last one brings it back (effectivePlans).
export function togglePlan(selection: PlanSelection, plan: PlanTarget): PlanSelection {
  if (selection === 'all') return [plan]
  const rest = selection.filter((p) => p !== plan)
  return rest.length < selection.length ? (rest.length > 0 ? rest : 'all') : [...selection, plan]
}

// The one plan a new entry or a copy starts with: the user's own if it is shown, else the first group chosen.
export const presetPlan = (selection: PlanSelection): PlanTarget =>
  selection === 'all' || selection.includes('me') ? 'me' : selection[0]

// The plan filter works in the FE, so the page needs one request per period (spec „Daten je Ansicht“).
export function filterEntries(entries: MealPlanEntry[], plans: PlanSelection | PlanTarget): MealPlanEntry[] {
  if (plans === 'all') return entries
  const shown = Array.isArray(plans) ? plans : [plans]
  return entries.filter((e) => shown.includes(e.groupId ?? 'me'))
}
