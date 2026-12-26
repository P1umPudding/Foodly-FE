import { act, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import type { MealPlanEntry } from '../../api/protocol'
import { localISODate } from '../../planner/dates'
import { mealSlots, slotIdOf } from '../../test/mealSlots'
import { HomeSectionsProvider, NothingToShow } from './HomeSections'
import { TodayPlanned } from './TodayPlanned'

vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useTags: () => ({ byId: {}, list: [], status: 'ready' }),
}))

// A fixed day, so a run over midnight does not ask for another one.
const NOW = new Date(2026, 11, 17, 12)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const today = localISODate(NOW)
let nextId = 1
function entry(meal: MealPlanEntry['meal'], part: Partial<MealPlanEntry>): MealPlanEntry {
  return {
    id: nextId++,
    groupId: null,
    date: today,
    slotId: slotIdOf(meal),
    meal,
    position: 0,
    servings: null,
    text: null,
    createdBy: 1,
    recipe: null,
    ...part,
  }
}
const recipe = (id: number, name: string | null) => ({ id, name, mainImage: null })

function setup(list: () => Promise<MealPlanEntry[]>, slots = () => Promise.resolve(mealSlots)) {
  const listSpy = vi.spyOn(foodly.mealPlan, 'list').mockImplementation(list)
  vi.spyOn(foodly.mealPlan.slots, 'list').mockImplementation(slots)
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([{ id: 9, name: 'Familie', owner: 1, members: [2] } as never])
  render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false}>
        <HomeSectionsProvider>
          <TodayPlanned />
          <NothingToShow />
        </HomeSectionsProvider>
      </MemoryRouter>
    </TooltipProvider>,
  )
  return listSpy
}
const nothingToShow = 'Hier erscheinen deine Kategorien und die zuletzt bearbeiteten Rezepte.'

describe('TodayPlanned (#671)', () => {
  it('asks for today only and shows breakfast → lunch → dinner, recipes as cards with their meal, free text as a line', async () => {
    const list = setup(() =>
      Promise.resolve([
        // The server's order is not the one to show: dinner comes before breakfast here.
        entry('dinner', { recipe: recipe(5, 'Lasagne') }),
        entry('breakfast', { text: 'Müsli' }),
        entry('lunch', { recipe: recipe(7, 'Suppe'), groupId: 9 }),
        entry('lunch', { recipe: recipe(8, null), groupId: 9, position: 1 }),
      ]),
    )
    const section = await screen.findByRole('region', { name: 'Heute geplant' })
    expect(list).toHaveBeenCalledWith({ from: today, to: today })
    // The meal label sits on each card and line, in the day's order.
    const labels = within(section)
      .getAllByText(/^(Frühstück|Mittag|Abend)$/)
      .map((l) => l.textContent)
    expect(labels).toEqual(['Frühstück', 'Mittag', 'Mittag', 'Abend'])
    const recipeLinks = within(section)
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'))
      .filter((h) => h?.startsWith('/recipes/'))
    expect(recipeLinks).toEqual(['/recipes/7', '/recipes/5'])
    expect(within(section).getByRole('link', { name: /Mittag.*Suppe/ })).toBeTruthy()
    // Free text and a recipe without access are no links.
    expect(within(section).getByText('Müsli').closest('a')).toBeNull()
    expect(within(section).getByText('Kein Zugriff').closest('a')).toBeNull()
    expect(within(section).getAllByText('Gruppe Familie').length).toBeGreaterThan(0)
    expect(within(section).getByRole('link', { name: 'Wochenplan' }).getAttribute('href')).toBe('/planner')
    expect(screen.queryByText(nothingToShow)).toBeNull()
  })

  it('puts entries without a slot last, as „Überlegung“ (#846)', async () => {
    setup(() =>
      Promise.resolve([
        entry('dinner', { slotId: null, recipe: recipe(6, 'Curry') }),
        entry('dinner', { recipe: recipe(5, 'Lasagne') }),
        // A slot added meanwhile, not loaded yet: planned all the same.
        entry('dinner', { slotId: 99, text: 'Brot', position: 1 }),
      ]),
    )
    const section = await screen.findByRole('region', { name: 'Heute geplant' })
    const labels = within(section)
      .getAllByText(/^(Abend|Ohne Slot|Überlegung|Lasagne|Curry|Brot)$/)
      .map((l) => l.textContent)
    expect(labels).toEqual(['Abend', 'Lasagne', 'Überlegung', 'Curry', 'Ohne Slot', 'Brot'])
  })

  it('keeps the position order within a meal, free text and cards mixed', async () => {
    setup(() =>
      Promise.resolve([
        entry('dinner', { recipe: recipe(5, 'Lasagne'), position: 2 }),
        entry('dinner', { text: 'Salat dazu', position: 0 }),
        entry('dinner', { recipe: recipe(6, 'Brot'), position: 1 }),
      ]),
    )
    const section = await screen.findByRole('region', { name: 'Heute geplant' })
    const order = within(section)
      .getAllByText(/^(Salat dazu|Brot|Lasagne)$/)
      .map((e) => e.textContent)
    // Name below the photo or in the placeholder: one visible text per entry without a photo.
    expect(order).toEqual(['Salat dazu', 'Brot', 'Lasagne'])
  })

  it('shows a card with a photo by its image and one without by the typographic placeholder', async () => {
    setup(() =>
      Promise.resolve([
        entry('lunch', { recipe: { id: 3, name: 'Mit Bild', mainImage: { id: 3, hash: 'ab12', name: null } } }),
        entry('dinner', { recipe: recipe(4, 'Ohne Bild') }),
      ]),
    )
    const section = await screen.findByRole('region', { name: 'Heute geplant' })
    expect(section.querySelectorAll('img')).toHaveLength(1)
    expect(within(section).getByTestId('today-type-name').textContent).toBe('Ohne Bild')
  })

  it.each([
    ['without entries', () => Promise.resolve([])],
    ['on a load error', () => Promise.reject(new Error('Server weg'))],
  ])('shows no section %s, and the "nothing to show" card as before', async (_name, list) => {
    setup(list)
    await screen.findByText(nothingToShow)
    expect(screen.queryByRole('region', { name: 'Heute geplant' })).toBeNull()
    expect(screen.queryByText('Server weg')).toBeNull()
  })

  it('shows no section when the slots can’t be loaded (#845)', async () => {
    setup(
      () => Promise.resolve([entry('dinner', { text: 'Suppe' })]),
      () => Promise.reject(new Error('Server weg')),
    )
    await screen.findByText(nothingToShow)
    expect(screen.queryByRole('region', { name: 'Heute geplant' })).toBeNull()
  })

  it('loads again when the tab becomes visible (the day may have changed)', async () => {
    const list = setup(() => Promise.resolve([entry('lunch', { text: 'Reste' })]))
    await screen.findByText('Reste')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('asks for the new day when the app comes back after midnight', async () => {
    const list = setup(() => Promise.resolve([entry('lunch', { text: 'Reste' })]))
    await screen.findByText('Reste')
    vi.setSystemTime(new Date(2026, 11, 18, 7))
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(list).toHaveBeenLastCalledWith({ from: '2026-12-18', to: '2026-12-18' })
  })
})
