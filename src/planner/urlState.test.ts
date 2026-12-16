import { describe, expect, it } from 'vitest'
import { effectivePlan, filterEntries, parsePlannerState, plannerSearch } from './urlState'
import type { MealPlanEntry } from '../api/protocol'

const today = new Date(2026, 11, 16)
const parse = (search: string) => parsePlannerState(new URLSearchParams(search), today)

describe('parsePlannerState', () => {
  it('reads view, date and plan', () => {
    expect(parse('?view=month&date=2026-12-03&plan=me')).toEqual({
      view: 'month',
      date: new Date(2026, 11, 3),
      plan: 'me',
    })
    expect(parse('?view=week&date=2027-01-01&plan=4').plan).toBe(4)
  })

  it('falls back to the week, today and every plan for missing or invalid values', () => {
    for (const search of ['', '?view=day&date=2026-02-30&plan=nobody', '?view=&date=16.12.2026&plan=0', '?plan=-3']) {
      expect(parse(search)).toEqual({ view: 'week', date: today, plan: 'all' })
    }
    expect(parse('?plan=1.5').plan).toBe('all')
    expect(parse('?plan=99999999999999999999').plan).toBe('all')
  })
})

describe('plannerSearch', () => {
  it('writes the state back, leaving out plan=all', () => {
    expect(plannerSearch({ view: 'week', date: new Date(2026, 11, 14), plan: 'all' })).toBe(
      '?view=week&date=2026-12-14',
    )
    expect(plannerSearch({ view: 'month', date: new Date(2026, 11, 14), plan: 7 })).toBe(
      '?view=month&date=2026-12-14&plan=7',
    )
  })

  it('round-trips', () => {
    const state = { view: 'week' as const, date: new Date(2026, 2, 29), plan: 'me' as const }
    expect(parse(plannerSearch(state))).toEqual(state)
  })
})

describe('plan filter', () => {
  const entry = (id: number, groupId: number | null) => ({ id, groupId }) as MealPlanEntry
  const entries = [entry(1, null), entry(2, 4), entry(3, 5)]

  it('keeps all, only the personal plan, or only one group', () => {
    expect(filterEntries(entries, 'all').map((e) => e.id)).toEqual([1, 2, 3])
    expect(filterEntries(entries, 'me').map((e) => e.id)).toEqual([1])
    expect(filterEntries(entries, 5).map((e) => e.id)).toEqual([3])
  })

  it('treats a group the user isn’t in as every plan, once the groups are known', () => {
    expect(effectivePlan(9, [4, 5])).toBe('all')
    expect(effectivePlan(4, [4, 5])).toBe(4)
    expect(effectivePlan(9, null)).toBe(9)
    expect(effectivePlan('me', [])).toBe('me')
  })
})
