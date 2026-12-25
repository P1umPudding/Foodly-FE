// The month grid (#666): two entries plus „+n“ per desktop cell, at most three dots on the phone.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MealPlanEntry, UserCategory } from '../../api/protocol'
import { monthGridRange } from '../../planner/dates'
import { groupByDayAndSlot } from '../../planner/grouping'
import { myRows, slotIdOf } from '../../test/mealSlots'
import { setViewport } from '../../test/viewport'
import { MonthGrid } from './MonthGrid'

const category = { id: 1, name: 'Süß', color: '#e11d48', recipes: [3] } as unknown as UserCategory
vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCategories: () => ({ list: [category], status: 'ready', error: null, retry: () => {} }),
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
const { from, to } = monthGridRange(new Date(2026, 11, 16))

function renderGrid(onSelect = vi.fn()) {
  render(
    <MonthGrid
      days={groupByDayAndSlot(busy, myRows, from, to)}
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
  it('shows whole weeks from Monday, two entries plus „+n“ per cell on the desktop', () => {
    setViewport(1200)
    renderGrid()
    const grid = screen.getByRole('group', { name: 'Dez. 2026' })
    expect(within(grid).getAllByRole('button')).toHaveLength(35)
    const busyDay = screen.getByRole('button', {
      name: 'Mi 16.12., 4 Einträge: Pfannkuchen, Essen 2, Essen 3, Essen 4',
    })
    within(busyDay).getByText('Pfannkuchen')
    within(busyDay).getByText('Essen 2')
    expect(within(busyDay).queryByText('Essen 3')).toBeNull()
    within(busyDay).getByText('+2')
    // Exactly two: no „+0“.
    const twoDay = screen.getByRole('button', { name: 'Do 17.12., 2 Einträge: Essen 5, Essen 6' })
    expect(within(twoDay).queryByText(/^\+/)).toBeNull()
    // The recipe's dot takes its category colour, a free text's is neutral.
    const [recipeDot, textDot] = within(busyDay).getAllByTestId('planner-dot')
    expect(recipeDot.className).toContain('bg-cat-dot')
    expect(recipeDot.getAttribute('style')).toContain('--cat-dot')
    expect(textDot.className).toContain('bg-muted-foreground')
  })

  it('marks today and the selected day and dims the neighbouring months', () => {
    setViewport(390)
    renderGrid()
    const today = screen.getByRole('button', { name: 'Mi 16.12., 4 Einträge' })
    expect(today.getAttribute('aria-current')).toBe('date')
    expect(today.getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'Do 17.12., 2 Einträge' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Mo 30.11., 1 Eintrag' }).className).toContain('text-muted-foreground')
    expect(today.className).not.toContain('text-muted-foreground')
  })

  it('selects the day on a click anywhere in the cell, „+n“ included', () => {
    setViewport(1200)
    const onSelect = renderGrid()
    fireEvent.click(screen.getByText('+2'))
    expect(onSelect).toHaveBeenLastCalledWith(new Date(2026, 11, 16))
    fireEvent.click(screen.getByRole('button', { name: 'Fr 01.01., nichts geplant' }))
    // Names on the desktop read as plain text, tag tokens included.
    expect(onSelect).toHaveBeenLastCalledWith(new Date(2027, 0, 1))
  })

  it('shows the date and at most three dots per day on the phone', () => {
    setViewport(390)
    renderGrid()
    const busyDay = screen.getByRole('button', { name: 'Mi 16.12., 4 Einträge' })
    expect(within(busyDay).getAllByTestId('planner-dot')).toHaveLength(3)
    expect(within(busyDay).queryByText('Pfannkuchen')).toBeNull()
    expect(within(busyDay).queryByText('+1')).toBeNull()
    expect(
      within(screen.getByRole('button', { name: 'Do 17.12., 2 Einträge' })).getAllByTestId('planner-dot'),
    ).toHaveLength(2)
  })
})
