// The month grid (#666): a line per used slot on the desktop, the used slots' icons on the phone.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MealPlanEntry, MealSlot } from '../../api/protocol'
import { categoryColorVars } from '../../lib/categoryColor'
import { monthGridRange } from '../../planner/dates'
import { groupByDayAndSlot } from '../../planner/grouping'
import { slotRows } from '../../planner/slots'
import { mealSlots, slotIdOf } from '../../test/mealSlots'
import { setViewport } from '../../test/viewport'
import { MonthGrid } from './MonthGrid'

vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
}))

const entry = (id: number, date: string, over: Partial<MealPlanEntry> = {}): MealPlanEntry => ({
  id,
  date,
  slotId: 3,
  meal: 'dinner',
  groupId: null,
  position: id,
  servings: null,
  text: `Essen ${id}`,
  createdBy: 1,
  recipe: null,
  ...over,
})

const busy = [
  entry(1, '2026-12-16', {
    slotId: slotIdOf('breakfast'),
    text: null,
    recipe: { id: 3, name: 'Pfannkuchen', mainImage: null },
  }),
  entry(2, '2026-12-16', { slotId: slotIdOf('lunch') }),
  entry(3, '2026-12-16'),
  entry(4, '2026-12-16'),
  entry(5, '2026-12-17'),
  entry(6, '2026-12-17'),
  entry(7, '2026-11-30'),
]
const SNACK: MealSlot = { ...mealSlots[2], id: 90, name: 'Snack', color: '#123456', position: 3 }
const rows = slotRows([...mealSlots.slice(0, 3), SNACK], ['me'], [])
const dotOf = ({ color }: MealSlot) =>
  (categoryColorVars({ color, colorLight: null, colorDark: null }).style as Record<string, string>)['--cat-dot-l']
const { from, to } = monthGridRange(new Date(2026, 11, 16))

function renderGrid(onSelect = vi.fn(), entries = busy) {
  render(
    <MonthGrid
      days={groupByDayAndSlot(entries, rows, from, to)}
      month={11}
      title="Dez. 2026"
      today="2026-12-16"
      selected="2026-12-17"
      onSelect={onSelect}
    />,
  )
  return onSelect
}

afterEach(() => vi.restoreAllMocks())

describe('MonthGrid', () => {
  it('shows whole weeks from Monday and a line per used slot with its first entry on the desktop', () => {
    setViewport(1200)
    renderGrid()
    const grid = screen.getByRole('group', { name: 'Dez. 2026' })
    expect(within(grid).getAllByRole('button')).toHaveLength(35)
    const busyDay = screen.getByRole('button', {
      name: 'Mi 16.12., 4 Einträge: Pfannkuchen, Essen 2, Essen 3, Essen 4',
    })
    for (const name of ['Pfannkuchen', 'Essen 2', 'Essen 3']) within(busyDay).getByText(name)
    expect(within(busyDay).queryByText('Essen 4')).toBeNull()
    within(busyDay).getByText('+1')
    expect(within(busyDay).getAllByTestId('slot-icon')).toHaveLength(3)
    expect(within(busyDay).queryByTestId('planner-dot')).toBeNull()
    // Two entries of one slot: one line, the second counts.
    const twoDay = screen.getByRole('button', { name: 'Do 17.12., 2 Einträge: Essen 5, Essen 6' })
    expect(within(twoDay).getAllByTestId('slot-icon')).toHaveLength(1)
    within(twoDay).getByText('+1')
    // Everything shown: no „+0“.
    expect(within(screen.getByRole('button', { name: /^Mo 30\.11\./ })).queryByText(/^\+/)).toBeNull()
  })

  it('counts entries, not slots, in the desktop’s „+n“', () => {
    setViewport(1200)
    renderGrid(vi.fn(), [...busy, entry(8, '2026-12-16', { slotId: 90 }), entry(9, '2026-12-16', { slotId: null })])
    const day = screen.getByRole('button', { name: /^Mi 16\.12\., 6 Einträge/ })
    expect(within(day).getAllByTestId('slot-icon')).toHaveLength(3)
    within(day).getByText('+3')
  })

  it('marks today and the selected day and dims the neighbouring months', () => {
    setViewport(390)
    renderGrid()
    const today = screen.getByRole('button', { name: 'Mi 16.12., 4 Einträge: Frühstück, Mittag, Abend' })
    expect(today.getAttribute('aria-current')).toBe('date')
    expect(today.getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'Do 17.12., 2 Einträge: Abend' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(screen.getByRole('button', { name: 'Mo 30.11., 1 Eintrag: Abend' }).className).toContain(
      'text-muted-foreground',
    )
    expect(today.className).not.toContain('text-muted-foreground')
  })

  it('selects the day on a click anywhere in the cell, „+n“ included', () => {
    setViewport(1200)
    const onSelect = renderGrid()
    fireEvent.click(within(screen.getByRole('button', { name: /^Mi 16\.12\./ })).getByText('+1'))
    expect(onSelect).toHaveBeenLastCalledWith(new Date(2026, 11, 16))
    fireEvent.click(screen.getByRole('button', { name: 'Fr 01.01., nichts geplant' }))
    // Names on the desktop read as plain text, tag tokens included.
    expect(onSelect).toHaveBeenLastCalledWith(new Date(2027, 0, 1))
  })

  it('shows one icon per used slot in slot order on the phone, at most three, then „+n“', () => {
    setViewport(390)
    renderGrid(vi.fn(), [...busy, entry(8, '2026-12-16', { slotId: 90 })])
    const fourSlots = screen.getByRole('button', {
      name: 'Mi 16.12., 5 Einträge: Frühstück, Mittag, Abend, Snack',
    })
    const icons = within(fourSlots).getAllByTestId('slot-icon')
    expect(icons.map((i) => i.style.getPropertyValue('--cat-dot-l'))).toEqual(mealSlots.slice(0, 3).map(dotOf))
    within(fourSlots).getByText('+1')
    expect(within(fourSlots).queryByText('Pfannkuchen')).toBeNull()
    const oneSlot = screen.getByRole('button', { name: 'Do 17.12., 2 Einträge: Abend' })
    expect(within(oneSlot).getAllByTestId('slot-icon')).toHaveLength(1)
    expect(within(oneSlot).queryByText(/^\+/)).toBeNull()
  })

  it('shows „Überlegungen“ as one neutral icon at the end', () => {
    setViewport(390)
    const loose = { slotId: null }
    renderGrid(vi.fn(), [entry(1, '2026-12-16', loose), entry(2, '2026-12-16', loose), entry(3, '2026-12-16')])
    const day = screen.getByRole('button', { name: 'Mi 16.12., 3 Einträge: Abend, Überlegungen' })
    const icons = within(day).getAllByTestId('slot-icon')
    expect(icons).toHaveLength(2)
    expect(icons[0].getAttribute('class')).not.toContain('text-muted-foreground')
    expect(icons[1].getAttribute('class')).toContain('text-muted-foreground')
  })

  it('counts „Überlegungen“ in the phone’s „+n“ after three used slots', () => {
    setViewport(390)
    renderGrid(vi.fn(), [...busy, entry(8, '2026-12-16', { slotId: null })])
    const day = screen.getByRole('button', {
      name: 'Mi 16.12., 5 Einträge: Frühstück, Mittag, Abend, Überlegungen',
    })
    expect(within(day).getAllByTestId('slot-icon')).toHaveLength(3)
    within(day).getByText('+1')
  })
})
