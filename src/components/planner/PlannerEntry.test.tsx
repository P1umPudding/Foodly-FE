import type { ReactNode } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Group, MealPlanEntry, UserCategory } from '../../api/protocol'
import { groupByDayAndSlot } from '../../planner/grouping'
import { allRows } from '../../test/mealSlots'
import { categoryColorVars } from '../../lib/categoryColor'
import { setCoarsePointer, setViewport } from '../../test/viewport'
import { PlannerEntry } from './PlannerEntry'
import { WeekGrid } from './WeekGrid'
import { WeekList } from './WeekList'

const categories = vi.hoisted(() => ({ list: [] as UserCategory[] }))
vi.mock('../../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: categories.list, status: 'ready', error: null, retry: () => {} }),
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useIngredients: () => ({ byId: {}, list: [], status: 'ready', retry: () => {} }),
}))

const category = (id: number, recipes: number[], color: string): UserCategory =>
  ({ id, name: `K${id}`, color, recipes }) as unknown as UserCategory

const entry = (over: Partial<MealPlanEntry> & Pick<MealPlanEntry, 'id'>): MealPlanEntry => ({
  groupId: null,
  date: '2026-12-16',
  slotId: 3,
  meal: 'dinner',
  position: 0,
  servings: null,
  text: null,
  createdBy: 1,
  recipe: null,
  ...over,
})
const recipe = (id: number, name: string | null, photo?: string) => ({
  id,
  name,
  mainImage: photo ? { id: 1, hash: photo, name: null } : null,
})
const dinner = allRows[2]
const photos = () => document.querySelectorAll<HTMLImageElement>('img[loading="lazy"]')

const wrap = (ui: ReactNode) =>
  render(
    <MemoryRouter useTransitions={false}>
      <TooltipProvider>{ui}</TooltipProvider>
    </MemoryRouter>,
  )

afterEach(() => {
  categories.list = []
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
})

describe('PlannerEntry', () => {
  it('links a recipe, coloured by the first of the user’s categories that holds it', () => {
    categories.list = [category(1, [5], '#111111'), category(2, [3], '#e11d48'), category(3, [3], '#10b981')]
    wrap(
      <PlannerEntry
        entry={entry({ id: 1, recipe: recipe(3, 'Pfannkuchen') })}
        groupName={undefined}
        row={dinner}
        variant="cell"
        onEdit={vi.fn()}
      />,
    )
    const link = screen.getByRole('link', { name: 'Pfannkuchen' })
    expect(link.getAttribute('href')).toBe('/recipes/3')
    const dot = screen.getByTestId('planner-dot')
    expect(dot.hasAttribute('data-cat')).toBe(true)
    const expected = categoryColorVars(categories.list[1]).style as Record<string, string>
    expect(dot.style.getPropertyValue('--cat-dot-l')).toBe(expected['--cat-dot-l'])
    expect(expected['--cat-dot-l']).not.toBe(
      (categoryColorVars(categories.list[2]).style as Record<string, string>)['--cat-dot-l'],
    )
    // The whole card is the link's hit area.
    expect(link.className).toContain('after:inset-0')
  })

  it('keeps the dot neutral for a recipe in none of the user’s categories', () => {
    wrap(
      <PlannerEntry
        entry={entry({ id: 1, recipe: recipe(3, 'Pfannkuchen') })}
        groupName={undefined}
        row={dinner}
        variant="row"
        onEdit={vi.fn()}
      />,
    )
    const dot = screen.getByTestId('planner-dot')
    expect(dot.hasAttribute('data-cat')).toBe(false)
    expect(dot.className).toContain('bg-cat-dot')
  })

  it('shows the photo, loaded near the screen only; without one the card has no picture part', () => {
    const { unmount } = wrap(
      <PlannerEntry
        entry={entry({ id: 1, recipe: recipe(3, 'Pfannkuchen', 'abc') })}
        groupName={undefined}
        row={dinner}
        variant="cell"
        onEdit={vi.fn()}
      />,
    )
    expect(photos()).toHaveLength(1)
    // A photo that doesn't load leaves its place, so the cards below don't jump, and the entry stays usable.
    fireEvent.error(photos()[0])
    expect(photos()).toHaveLength(0)
    screen.getByTestId('image-fallback')
    screen.getByRole('link', { name: 'Pfannkuchen' })
    unmount()
    for (const over of [{ recipe: recipe(4, 'Suppe') }, { recipe: recipe(8, null, 'def') }, { text: 'Essen gehen' }]) {
      const view = wrap(
        <PlannerEntry
          entry={entry({ id: 1, ...over })}
          groupName={undefined}
          row={dinner}
          variant="cell"
          onEdit={vi.fn()}
        />,
      )
      expect(document.querySelector('.bg-muted')).toBeNull()
      view.unmount()
    }
  })

  it('shows meal, name and thumbnail in a row; a free text and „Kein Zugriff“ have no thumbnail', () => {
    const { unmount } = wrap(
      <PlannerEntry
        entry={entry({ id: 1, recipe: recipe(3, 'Pfannkuchen', 'xyz') })}
        groupName={undefined}
        row={dinner}
        variant="row"
        onEdit={vi.fn()}
      />,
    )
    screen.getByText('Abend')
    expect(photos()).toHaveLength(1)
    unmount()
    wrap(
      <PlannerEntry
        entry={entry({ id: 1, text: 'Reste' })}
        groupName={undefined}
        row={dinner}
        variant="row"
        onEdit={vi.fn()}
      />,
    )
    expect(document.querySelector('.bg-muted')).toBeNull()
  })

  it('shows a free text as a plain line', () => {
    wrap(
      <PlannerEntry
        entry={entry({ id: 1, text: 'Essen gehen' })}
        groupName={undefined}
        row={dinner}
        variant="cell"
        onEdit={vi.fn()}
      />,
    )
    screen.getByText('Essen gehen')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('shows „Kein Zugriff“ without a link for a recipe the user can no longer see', () => {
    wrap(
      <PlannerEntry
        entry={entry({ id: 1, recipe: recipe(8, null) })}
        groupName={undefined}
        row={dinner}
        variant="row"
        onEdit={vi.fn()}
      />,
    )
    expect(screen.getByText('Kein Zugriff').className).toContain('text-muted-foreground')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('marks a group entry: icon with a label in the grid, the name as text in the phone row', () => {
    const groupEntry = entry({ id: 1, groupId: 4, text: 'Grillen' })
    const { unmount } = wrap(
      <PlannerEntry entry={groupEntry} groupName="WG" row={dinner} variant="cell" onEdit={vi.fn()} />,
    )
    screen.getByRole('img', { name: 'Gruppe WG' })
    expect(screen.queryByText('Gruppe WG')).toBeNull()
    unmount()
    wrap(<PlannerEntry entry={groupEntry} groupName="WG" row={dinner} variant="row" onEdit={vi.fn()} />)
    screen.getByText('Gruppe WG')
  })

  it('opens the entry for editing: „⋯“ beside the link on the desktop, the whole row on the phone (#668)', () => {
    const pancakes = entry({ id: 1, groupId: 4, recipe: recipe(3, 'Pfannkuchen') })
    const onEdit = vi.fn()
    setViewport(1200)
    const { unmount } = wrap(
      <PlannerEntry entry={pancakes} groupName="WG" row={dinner} variant="cell" onEdit={onEdit} />,
    )
    screen.getByRole('link', { name: 'Pfannkuchen' })
    fireEvent.click(screen.getByRole('button', { name: 'Pfannkuchen, Gruppe WG bearbeiten' }))
    expect(onEdit).toHaveBeenCalledTimes(1)
    unmount()

    setViewport(390)
    wrap(<PlannerEntry entry={pancakes} groupName="WG" row={dinner} variant="row" onEdit={onEdit} />)
    // No link nested in the button: the dialog has „Rezept öffnen“.
    expect(screen.queryByRole('link')).toBeNull()
    const row = screen.getByRole('button', { name: 'Pfannkuchen, Gruppe WG bearbeiten' })
    within(row).getByText('Gruppe WG')
    fireEvent.click(row)
    expect(onEdit).toHaveBeenCalledTimes(2)
    setViewport(1024)
  })

  it('names the group as text in the grid on touch, where a tooltip never opens', () => {
    setCoarsePointer(true)
    wrap(
      <PlannerEntry
        entry={entry({ id: 1, groupId: 4, text: 'Grillen' })}
        groupName="WG"
        row={dinner}
        variant="cell"
        onEdit={vi.fn()}
      />,
    )
    screen.getByText('Gruppe WG')
    setCoarsePointer(false)
  })
})

const wg: Group = { id: 4, name: 'WG', owner: 1, members: [] }
const from = new Date(2026, 11, 14)
const to = new Date(2026, 11, 20)

describe('WeekGrid', () => {
  it('shows two entries per cell and opens the rest with „+n weitere“', () => {
    const entries = [1, 2, 3].map((id) => entry({ id, position: id, text: `Gang ${id}` }))
    const onAdd = vi.fn()
    wrap(
      <WeekGrid
        days={groupByDayAndSlot(entries, allRows, from, to)}
        today="2026-12-16"
        groups={[wg]}
        onAdd={onAdd}
        onEdit={vi.fn()}
      />,
    )
    const cell = screen.getByRole('group', { name: 'Mi 16.12., Abend' })
    expect(within(cell).queryByText('Gang 3')).toBeNull()
    fireEvent.click(within(cell).getByRole('button', { name: '+1 weitere' }))
    within(cell).getByText('Gang 3')
    expect(within(cell).queryByRole('button', { name: /weitere/ })).toBeNull()
    // The button is gone, so focus goes to the opened cell rather than the page.
    expect(document.activeElement).toBe(cell)
    expect(screen.getAllByRole('group')).toHaveLength(21)
    fireEvent.click(within(cell).getByRole('button', { name: 'Mi 16.12., Abend: einplanen' }))
    expect(onAdd).toHaveBeenCalledWith(new Date(2026, 11, 16), allRows[2])
  })

  it('gives only a cell’s first card a photo, and an empty cell one „+“ over the whole field', () => {
    const entries = [1, 2].map((id) => entry({ id, position: id, recipe: recipe(id, `Rezept ${id}`, `week-${id}`) }))
    const onAdd = vi.fn()
    wrap(
      <WeekGrid
        days={groupByDayAndSlot(entries, allRows, from, to)}
        today="2026-12-16"
        groups={[]}
        onAdd={onAdd}
        onEdit={vi.fn()}
      />,
    )
    const cell = screen.getByRole('group', { name: 'Mi 16.12., Abend' })
    expect(within(cell).getAllByRole('link')).toHaveLength(2)
    expect(photos()).toHaveLength(1)
    // One „+“ per meal, in the filled cell too.
    within(cell).getByRole('button', { name: 'Mi 16.12., Abend: einplanen' })
    const empty = screen.getByRole('button', { name: 'Mi 16.12., Mittag: einplanen' })
    expect(empty.className).toContain('grow')
    expect(empty.className).not.toContain('opacity-0')
    fireEvent.click(empty)
    expect(onAdd).toHaveBeenCalledWith(new Date(2026, 11, 16), allRows[1])
  })

  it('keeps the focus on „+“ while the cell fills up', () => {
    const grid = (n: number) => (
      <MemoryRouter useTransitions={false}>
        <TooltipProvider>
          <WeekGrid
            days={groupByDayAndSlot(
              Array.from({ length: n }, (_, i) => entry({ id: i + 1, position: i, text: `Gang ${i + 1}` })),
              allRows,
              from,
              to,
            )}
            today="2026-12-16"
            groups={[]}
            onAdd={vi.fn()}
            onEdit={vi.fn()}
          />
        </TooltipProvider>
      </MemoryRouter>
    )
    const { rerender } = render(grid(0))
    const add = screen.getByRole('button', { name: 'Mi 16.12., Abend: einplanen' })
    add.focus()
    for (const n of [1, 2, 3]) {
      rerender(grid(n))
      expect(document.activeElement).toBe(add)
    }
  })

  it('shows „Kein Zugriff“ as a card without a link', () => {
    wrap(
      <WeekGrid
        days={groupByDayAndSlot([entry({ id: 1, recipe: recipe(8, null) })], allRows, from, to)}
        today="2026-12-16"
        groups={[]}
        onAdd={vi.fn()}
        onEdit={vi.fn()}
      />,
    )
    const cell = screen.getByRole('group', { name: 'Mi 16.12., Abend' })
    within(cell).getByText('Kein Zugriff')
    expect(within(cell).queryByRole('link')).toBeNull()
    within(cell).getByRole('button', { name: 'Kein Zugriff bearbeiten' })
  })

  it('marks today in its column head', () => {
    wrap(
      <WeekGrid
        days={groupByDayAndSlot([], allRows, from, to)}
        today="2026-12-16"
        groups={[]}
        onAdd={vi.fn()}
        onEdit={vi.fn()}
      />,
    )
    const today = document.querySelector('[aria-current="date"]') as HTMLElement
    expect(today.textContent).toBe('Mi 16.12.Heute')
    expect(screen.getAllByText('Heute')).toHaveLength(1)
  })
})

describe('WeekList', () => {
  it('has a sticky head per day, „Frühstück planen“ rows for empty meals, and scrolls to today once per week', () => {
    const scroll = vi.fn()
    // jsdom has no scrollIntoView.
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scroll, configurable: true })
    const days = groupByDayAndSlot([entry({ id: 1, text: 'Suppe' })], allRows, from, to)
    const onAdd = vi.fn()
    const { rerender } = wrap(<WeekList days={days} today="2026-12-16" groups={[]} onAdd={onAdd} onEdit={vi.fn()} />)
    const heads = screen.getAllByRole('heading', { level: 3 })
    expect(heads.map((h) => h.textContent)).toEqual([
      'Mo 14.12.',
      'Di 15.12.',
      'Mi 16.12.Heute',
      'Do 17.12.',
      'Fr 18.12.',
      'Sa 19.12.',
      'So 20.12.',
    ])
    expect(heads[0].className).toContain('sticky')
    const today = screen.getByRole('region', { name: 'Mi 16.12.Heute' })
    within(today).getByText('Suppe')
    const breakfast = within(today).getByRole('button', { name: 'Mi 16.12., Frühstück: einplanen' })
    expect(breakfast.textContent).toBe('Frühstück planen')
    fireEvent.click(within(today).getByRole('button', { name: 'Mi 16.12., Mittag: einplanen' }))
    expect(onAdd).toHaveBeenCalledWith(new Date(2026, 11, 16), allRows[1])
    // A filled meal keeps a „+“ for a further entry.
    within(today).getByRole('button', { name: 'Mi 16.12., Abend: einplanen' })
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(scroll.mock.contexts[0]).toBe(today)
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' })

    rerender(
      <MemoryRouter useTransitions={false}>
        <TooltipProvider>
          <WeekList days={[...days]} today="2026-12-16" groups={[]} onAdd={onAdd} onEdit={vi.fn()} />
        </TooltipProvider>
      </MemoryRouter>,
    )
    expect(scroll).toHaveBeenCalledTimes(1)
  })
})
