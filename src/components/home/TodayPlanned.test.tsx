import { act, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import type { MealPlanEntry } from '../../api/protocol'
import { localISODate } from '../../planner/dates'
import { HomeSectionsProvider, NothingToShow } from './HomeSections'
import { TodayPlanned } from './TodayPlanned'

vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useTags: () => ({ byId: {}, list: [], status: 'ready' }),
}))

afterEach(() => vi.restoreAllMocks())

const today = localISODate(new Date())
let nextId = 1
function entry(meal: MealPlanEntry['meal'], part: Partial<MealPlanEntry>): MealPlanEntry {
  return {
    id: nextId++,
    groupId: null,
    date: today,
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

function setup(list: () => Promise<MealPlanEntry[]>) {
  const listSpy = vi.spyOn(foodly.mealPlan, 'list').mockImplementation(list)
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
  it('asks for today only and shows the meals in order, recipes as cards, free text as a line', async () => {
    const list = setup(() =>
      Promise.resolve([
        // The server's order (meal, position) is not the one to show: dinner comes before breakfast here.
        entry('dinner', { recipe: recipe(5, 'Lasagne') }),
        entry('breakfast', { text: 'Müsli' }),
        entry('lunch', { recipe: recipe(7, 'Suppe'), groupId: 9 }),
        entry('lunch', { recipe: recipe(8, null), groupId: 9 }),
      ]),
    )
    const section = await screen.findByRole('region', { name: 'Heute geplant' })
    expect(list).toHaveBeenCalledWith({ from: today, to: today })
    expect(
      within(section)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Frühstück', 'Mittag', 'Abend'])
    const recipeLinks = within(section)
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'))
      .filter((h) => h?.startsWith('/recipes/'))
    expect(recipeLinks).toEqual(['/recipes/7', '/recipes/5'])
    // Free text and a recipe without access are no links.
    expect(within(section).getByText('Müsli').closest('a')).toBeNull()
    expect(within(section).getByText('Kein Zugriff').closest('a')).toBeNull()
    expect(within(section).getAllByText('Gruppe Familie').length).toBeGreaterThan(0)
    expect(within(section).getByRole('link', { name: 'Wochenplan' }).getAttribute('href')).toBe('/planner')
    expect(screen.queryByText(nothingToShow)).toBeNull()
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

  it('loads again when the tab becomes visible (the day may have changed)', async () => {
    const list = setup(() => Promise.resolve([entry('lunch', { text: 'Reste' })]))
    await screen.findByText('Reste')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(list).toHaveBeenCalledTimes(2)
  })
})
