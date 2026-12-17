// Calendar days for the planner. A plan date is the user's local calendar day (`YYYY-MM-DD`, spec B-P), so every value
// here is built from local-time fields, never from toISOString (that is UTC and shifts the day near midnight).

export type DateRange = { from: Date; to: Date }

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
export const WEEKDAYS_FROM_MONDAY = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const MONTHS = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.']

const pad = (n: number) => String(n).padStart(2, '0')

export function localISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// Local midnight of the day, or null for anything that isn't a real `YYYY-MM-DD` day (2026-02-30, a URL typo).
export function parseISODate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null
}

// Calendar days, not 24-hour steps: a day across a daylight-saving change has 23 or 25 hours.
export function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)
}

export function startOfWeek(d: Date): Date {
  const sinceMonday = (d.getDay() + 6) % 7
  return addDays(d, -sinceMonday)
}

export function weekRange(d: Date): DateRange {
  const from = startOfWeek(d)
  return { from, to: addDays(from, 6) }
}

// The month view's grid: whole weeks, Monday to Sunday, so the days of the neighbouring months at its edges count too.
export function monthGridRange(d: Date): DateRange {
  const first = new Date(d.getFullYear(), d.getMonth(), 1)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0)
  return { from: startOfWeek(first), to: addDays(startOfWeek(last), 6) }
}

// ‹ › in the month view: the 1st of the month `months` away, or today when that is the month of today, so the day list
// below the grid starts on a day that exists in every month.
export function stepMonth(d: Date, months: number, today: Date): Date {
  const first = new Date(d.getFullYear(), d.getMonth() + months, 1)
  return sameMonth(first, today) ? today : first
}

export function sameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()
}

export function toISORange({ from, to }: DateRange): { from: string; to: string } {
  return { from: localISODate(from), to: localISODate(to) }
}

// Inclusive count of calendar days, safe across daylight-saving changes (UTC day numbers of the local dates).
export function daysBetween(from: Date, to: Date): number {
  const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000
  return dayNumber(to) - dayNumber(from)
}

// „Mo 14.12.“
export function formatDayLabel(d: Date): string {
  return `${WEEKDAYS[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`
}

// Week: „14.–20. Dez.“, across a month „28. Dez. – 3. Jan.“. Month: „Dez. 2026“.
export function formatRangeTitle(view: 'week' | 'month', d: Date): string {
  if (view === 'month') return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
  const { from, to } = weekRange(d)
  return from.getMonth() === to.getMonth()
    ? `${from.getDate()}.–${to.getDate()}. ${MONTHS[to.getMonth()]}`
    : `${from.getDate()}. ${MONTHS[from.getMonth()]} – ${to.getDate()}. ${MONTHS[to.getMonth()]}`
}
