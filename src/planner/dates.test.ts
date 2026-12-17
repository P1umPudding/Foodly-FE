import { describe, expect, it } from 'vitest'
import {
  addDays,
  daysBetween,
  formatDayLabel,
  formatRangeTitle,
  localISODate,
  monthGridRange,
  parseISODate,
  startOfWeek,
  stepMonth,
  toISORange,
  weekRange,
} from './dates'

// Plan dates are local calendar days. The tests run in Europe/Berlin (vite.config.ts) for its daylight-saving change.

const day = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min)

it('runs in Europe/Berlin', () => {
  expect(day(2026, 1, 1).getTimezoneOffset()).toBe(-60)
  expect(day(2026, 7, 1).getTimezoneOffset()).toBe(-120)
})

describe('localISODate', () => {
  it('takes the local day at midnight, where UTC is still the day before', () => {
    expect(localISODate(day(2026, 12, 14))).toBe('2026-12-14')
    expect(day(2026, 12, 14).toISOString().slice(0, 10)).toBe('2026-12-13')
    expect(localISODate(day(2026, 12, 14, 23, 59))).toBe('2026-12-14')
  })

  it('holds on the days the clocks change', () => {
    for (const [m, d] of [
      [3, 29],
      [10, 25],
    ]) {
      expect(localISODate(day(2026, m, d))).toBe(`2026-${String(m).padStart(2, '0')}-${d}`)
      expect(localISODate(day(2026, m, d, 23, 59))).toBe(`2026-${String(m).padStart(2, '0')}-${d}`)
    }
  })
})

describe('parseISODate', () => {
  it('gives local midnight of the day', () => {
    expect(parseISODate('2026-03-29')).toEqual(day(2026, 3, 29))
  })

  it('refuses malformed and non-existent days', () => {
    for (const value of ['2026-02-30', '2026-13-01', '2026-1-01', '14.12.2026', ''])
      expect(parseISODate(value)).toBeNull()
  })
})

describe('addDays and daysBetween', () => {
  it('step calendar days across the daylight-saving changes', () => {
    expect(localISODate(addDays(day(2026, 3, 28), 1))).toBe('2026-03-29')
    expect(localISODate(addDays(day(2026, 3, 28), 2))).toBe('2026-03-30')
    expect(localISODate(addDays(day(2026, 10, 26), -2))).toBe('2026-10-24')
    expect(daysBetween(day(2026, 3, 28), day(2026, 3, 30))).toBe(2)
    expect(daysBetween(day(2026, 10, 24), day(2026, 10, 26))).toBe(2)
  })

  it('crosses month and year ends', () => {
    expect(localISODate(addDays(day(2026, 12, 31), 1))).toBe('2027-01-01')
    expect(localISODate(addDays(day(2026, 3, 1), -1))).toBe('2026-02-28')
  })
})

describe('weeks', () => {
  it('start on Monday; a Sunday belongs to the week before', () => {
    expect(startOfWeek(day(2026, 12, 20))).toEqual(day(2026, 12, 14))
    expect(startOfWeek(day(2026, 12, 14, 18))).toEqual(day(2026, 12, 14))
    expect(startOfWeek(day(2026, 12, 16))).toEqual(day(2026, 12, 14))
  })

  it('range from Monday to Sunday, also across a clock change', () => {
    expect(toISORange(weekRange(day(2026, 12, 16)))).toEqual({ from: '2026-12-14', to: '2026-12-20' })
    expect(toISORange(weekRange(day(2026, 3, 29)))).toEqual({ from: '2026-03-23', to: '2026-03-29' })
  })
})

describe('monthGridRange', () => {
  it('covers whole weeks with the neighbouring months’ days', () => {
    expect(toISORange(monthGridRange(day(2026, 12, 16)))).toEqual({ from: '2026-11-30', to: '2027-01-03' })
  })

  it('starts on the 1st when that is a Monday and ends on a Sunday month end', () => {
    // June 2026: Monday the 1st, Tuesday the 30th. May 2026 ends on a Sunday.
    expect(toISORange(monthGridRange(day(2026, 6, 10)))).toEqual({ from: '2026-06-01', to: '2026-07-05' })
    expect(toISORange(monthGridRange(day(2026, 5, 10)))).toEqual({ from: '2026-04-27', to: '2026-05-31' })
  })
})

describe('stepMonth', () => {
  const today = day(2026, 12, 16)
  it('goes to the 1st of the next or previous month, across years', () => {
    expect(localISODate(stepMonth(day(2027, 1, 31), 1, today))).toBe('2027-02-01')
    expect(localISODate(stepMonth(day(2026, 12, 16), 1, today))).toBe('2027-01-01')
    expect(localISODate(stepMonth(day(2027, 1, 20), -2, today))).toBe('2026-11-01')
  })

  it('lands on today in today’s month', () => {
    expect(localISODate(stepMonth(day(2027, 1, 5), -1, today))).toBe('2026-12-16')
  })
})

describe('labels', () => {
  it('formats a day as „Mo 14.12.“', () => {
    expect(formatDayLabel(day(2026, 12, 14))).toBe('Mo 14.12.')
    expect(formatDayLabel(day(2027, 1, 3))).toBe('So 03.01.')
  })

  it('titles a week within a month, across a month and across a year', () => {
    expect(formatRangeTitle('week', day(2026, 12, 16))).toBe('14.–20. Dez.')
    expect(formatRangeTitle('week', day(2026, 12, 1))).toBe('30. Nov. – 6. Dez.')
    expect(formatRangeTitle('week', day(2026, 12, 31))).toBe('28. Dez. – 3. Jan.')
    expect(formatRangeTitle('week', day(2026, 3, 1))).toBe('23. Feb. – 1. März')
  })

  it('titles a month', () => {
    expect(formatRangeTitle('month', day(2026, 12, 16))).toBe('Dez. 2026')
    expect(formatRangeTitle('month', day(2026, 3, 29))).toBe('März 2026')
  })
})
