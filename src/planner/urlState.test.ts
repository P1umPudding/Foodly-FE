import { describe, expect, it } from 'vitest'
import { effectivePlans, filterEntries, parsePlannerState, plannerSearch, presetPlan, togglePlan } from './urlState'
import type { PlanSelection } from './urlState'
import type { MealPlanEntry } from '../api/protocol'

const today = new Date(2026, 11, 16)
const parse = (search: string) => parsePlannerState(new URLSearchParams(search), today)

describe('parsePlannerState', () => {
  it('reads view, date and plan', () => {
    expect(parse('?view=month&date=2026-12-03&plan=me')).toEqual({
      view: 'month',
      date: new Date(2026, 11, 3),
      plans: ['me'],
    })
    expect(parse('?view=week&date=2027-01-01&plan=4').plans).toEqual([4])
    expect(parse('?plan=5,me,4,5').plans).toEqual([5, 'me', 4])
    expect(parse('?plan=me%2C4').plans).toEqual(['me', 4])
    // Only the readable parts count.
    expect(parse('?plan=x,4,,-1').plans).toEqual([4])
  })

  it('falls back to the week, today and every plan for missing or invalid values', () => {
    for (const search of ['', '?view=day&date=2026-02-30&plan=nobody', '?view=&date=16.12.2026&plan=0', '?plan=-3']) {
      expect(parse(search)).toEqual({ view: 'week', date: today, plans: 'all' })
    }
    expect(parse('?plan=1.5').plans).toBe('all')
    expect(parse('?plan=99999999999999999999').plans).toBe('all')
  })
})

describe('plannerSearch', () => {
  it('writes the state back, leaving out plan=all', () => {
    expect(plannerSearch({ view: 'week', date: new Date(2026, 11, 14), plans: 'all' })).toBe(
      '?view=week&date=2026-12-14',
    )
    expect(plannerSearch({ view: 'month', date: new Date(2026, 11, 14), plans: [7] })).toBe(
      '?view=month&date=2026-12-14&plan=7',
    )
  })

  it('round-trips', () => {
    for (const plans of [['me'], [4, 5], ['me', 4]] as PlanSelection[]) {
      const state = { view: 'week' as const, date: new Date(2026, 2, 29), plans }
      expect(parse(plannerSearch(state))).toEqual(state)
    }
  })
})

describe('plan filter', () => {
  const entry = (id: number, groupId: number | null) => ({ id, groupId }) as MealPlanEntry
  const entries = [entry(1, null), entry(2, 4), entry(3, 5)]

  it('keeps every plan, or the entries of the chosen ones', () => {
    expect(filterEntries(entries, 'all').map((e) => e.id)).toEqual([1, 2, 3])
    expect(filterEntries(entries, ['me']).map((e) => e.id)).toEqual([1])
    expect(filterEntries(entries, ['me', 5]).map((e) => e.id)).toEqual([1, 3])
    expect(filterEntries(entries, 5).map((e) => e.id)).toEqual([3])
  })

  it('leaves out groups the user isn’t in, once the groups are known; nothing left or everything is „Alle“', () => {
    expect(effectivePlans([9], [4, 5])).toBe('all')
    expect(effectivePlans([9, 4], [4, 5])).toEqual([4])
    expect(effectivePlans([5, 'me'], [4, 5])).toEqual(['me', 5])
    expect(effectivePlans(['me', 5, 4], [4, 5])).toBe('all')
    expect(effectivePlans([4, 5], [4, 5])).toEqual([4, 5])
    expect(effectivePlans([9], null)).toEqual([9])
    expect(effectivePlans(['me'], [])).toEqual(['me'])
  })

  it('switches plans on and off; „Alle“ gives way to a plan and comes back with the last one', () => {
    expect(togglePlan('all', 4)).toEqual([4])
    expect(togglePlan([4], 'me')).toEqual([4, 'me'])
    expect(togglePlan([4, 'me'], 4)).toEqual(['me'])
    expect(togglePlan(['me'], 'me')).toBe('all')
  })

  it('presets the only plan, else the own one if it is shown, else the first group', () => {
    expect(presetPlan('all')).toBe('me')
    expect(presetPlan([5])).toBe(5)
    expect(presetPlan([4, 'me'])).toBe('me')
    expect(presetPlan([4, 5])).toBe(4)
  })
})
