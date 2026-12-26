import { describe, expect, it } from 'vitest'
import type { MealPlanEntry, MealSlot } from '../api/protocol'
import { allRows, mealSlots, myRows } from '../test/mealSlots'
import { groupByDayAndSlot } from './grouping'
import { defaultPlaces, LOOSE_ROW, planForRow, sameSlotNames, slotRows, slotTimeText } from './slots'

const slot = (id: number, groupId: number | null, name: string, color = '#111111'): MealSlot => ({
  ...mealSlots[0],
  id,
  groupId,
  name,
  color,
})
const names = (rows: { name: string }[]) => rows.map((r) => r.name)

describe('slotRows', () => {
  const slots = [
    slot(1, null, 'Mittag', '#aaaaaa'),
    slot(2, null, 'Abend'),
    slot(3, 4, 'Brunch'),
    slot(4, 4, 'mittag', '#bbbbbb'),
    slot(5, 5, 'Tee'),
  ]

  it('shares a row between slots of the same name, with the look and order of the user’s own plan', () => {
    const rows = slotRows(slots, 'all', [4, 5])
    expect(names(rows)).toEqual(['Mittag', 'Abend', 'Brunch', 'Tee'])
    expect(rows[0].look?.color).toBe('#aaaaaa')
    expect(rows[0].slots.map((s) => s.id)).toEqual([1, 4])
  })

  it('takes them from the first chosen group without „Ich“, and in the groups’ order for „Alle“', () => {
    const rows = slotRows(slots, [4, 5], [4, 5])
    expect(names(rows)).toEqual(['Brunch', 'mittag', 'Tee'])
    expect(rows[1].look?.color).toBe('#bbbbbb')
    expect(names(slotRows(slots, 'all', [5, 4]))).toEqual(['Mittag', 'Abend', 'Tee', 'Brunch'])
  })

  it('keeps a plan whose group isn’t known (yet) in „Alle“', () => {
    expect(names(slotRows(slots, 'all', []))).toEqual(['Mittag', 'Abend', 'Brunch', 'Tee'])
  })
})

it('plans into the preset plan, or the first one that has the row’s slot', () => {
  const [lunch, brunch] = slotRows([slot(1, null, 'Mittag'), slot(3, 4, 'Brunch')], 'all', [4])
  expect(planForRow(lunch, 'me')).toBe('me')
  expect(planForRow(brunch, 'me')).toBe(4)
})

describe('groupByDayAndSlot', () => {
  const day = new Date(2026, 11, 16)
  const entry = (id: number, slotId: number | null, position = 0) =>
    ({ id, slotId, position, date: '2026-12-16' }) as MealPlanEntry

  it('puts the entries of all plans in their shared row, by position', () => {
    const [{ rows }] = groupByDayAndSlot([entry(3, 43, 1), entry(1, 3), entry(2, 43)], allRows, day, day)
    expect(rows.map((r) => r.entries.map((e) => e.id))).toEqual([[], [], [1, 2, 3]])
  })

  it('adds a last row for entries without a known slot, only when there are any', () => {
    const [{ rows }] = groupByDayAndSlot([entry(1, null), entry(2, 99)], myRows, day, day)
    expect(rows).toHaveLength(4)
    expect(rows[3].row).toBe(LOOSE_ROW)
    expect(rows[3].entries.map((e) => e.id)).toEqual([1, 2])
    expect(groupByDayAndSlot([], myRows, day, day)[0].rows).toHaveLength(3)
  })
})

describe('copying into another plan', () => {
  const slots = [
    slot(1, null, 'Mittag'),
    slot(2, null, 'Snack'),
    slot(3, 4, 'mittag'),
    slot(4, 5, 'SNACK'),
    slot(5, 5, 'Mittag'),
  ]

  it('compares the slot names of two plans whatever their case and order', () => {
    expect(sameSlotNames(slots, 'me', 5)).toBe(true)
    expect(sameSlotNames(slots, 'me', 4)).toBe(false)
    expect(sameSlotNames(slots, 4, 'me')).toBe(false)
  })

  it('places entries on the shifted day, in the slot of the same name or none', () => {
    const entry = (id: number, slotId: number | null) => ({ id, slotId, date: '2026-12-31' }) as MealPlanEntry
    const places = defaultPlaces([entry(1, 1), entry(2, 2), entry(3, null)], slots, 4, 7)
    expect([...places.values()]).toEqual([
      { date: '2027-01-07', slotId: 3 },
      { date: '2027-01-07', slotId: null },
      { date: '2027-01-07', slotId: null },
    ])
  })
})

it.each([
  ['16:00', '~16 Uhr'],
  ['16:30', '~16:30 Uhr'],
  ['08:05', '~8:05 Uhr'],
  ['00:00', '~0 Uhr'],
])('shows the time %s as „%s“ (#850)', (time, text) => expect(slotTimeText(time)).toBe(text))
