// „Einplanen“ in the recipe detail (#669): the planner's dialog preset with the recipe, today, Abend and „Ich“; the toast
// after saving leads to that week.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { Toaster, TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openResponsiveMenu } from '../test/menu'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import type { MealPlanEntry, Recipe } from '../api/protocol'
import { chooseSlot, mealSlots, slotField } from '../test/mealSlots'
import { setCoarsePointer, setViewport } from '../test/viewport'

// The category row has its own tests (RecipeDetail.categories); here it would only need more catalog mocks.
vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))
vi.mock('../catalog/CatalogProvider', () => ({
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => () => {},
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
  useCurrentUserId: () => 1,
  useUsers: () => [],
}))
vi.mock('../catalog/listedRecipes', () => ({ useNoteListedRecipes: () => () => {} }))

const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../hooks/useOffline', async (original) => ({
  ...(await original<typeof import('../hooks/useOffline')>()),
  useOffline: () => network.offline,
}))

const VIEWER = { owner: 2, viewers: [1] }

const recipe = (over: Partial<Recipe> = {}): Recipe => ({
  id: 5,
  owner: 1,
  editors: [],
  viewers: [],
  createdAt: null,
  updatedAt: null,
  myAccessSince: null,
  name: 'Linsensuppe',
  tags: [],
  source: null,
  rating: [],
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: 4,
  sizeText: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [],
  ...over,
})

const saved: MealPlanEntry = {
  id: 50,
  groupId: null,
  date: '2026-12-16',
  slotId: 3,
  meal: 'dinner',
  position: 0,
  servings: 4,
  text: null,
  createdBy: 1,
  recipe: { id: 5, name: 'Linsensuppe', mainImage: null },
}

function PlannerStub() {
  const { search } = useLocation()
  return <p>planner{search}</p>
}

async function renderDetail(over: Partial<Recipe> = {}, width = 1280) {
  setViewport(width)
  const r = recipe(over)
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(r)
  vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [r], cursor: null })
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
  const create = vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue(saved)
  render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={['/recipes/5']}>
        <Routes>
          <Route path="/recipes/:id" element={<RecipeDetail />} />
          <Route path="/planner" element={<PlannerStub />} />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </TooltipProvider>,
  )
  await screen.findByRole('heading', { name: 'Linsensuppe' })
  return create
}

// Radix opens the menu on keyDown, not on click.
async function menuItem() {
  void openResponsiveMenu(screen.getByRole('button', { name: 'Weitere Aktionen' }))
  return within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Einplanen' })
}

async function planAndSee(create: ReturnType<typeof vi.spyOn>) {
  const dialog = within(await screen.findByRole('dialog', { name: 'Einplanen' }))
  // The recipe is fixed: shown by name, no search, no link back to the page it came from.
  within(dialog.getByRole('group', { name: 'Rezept' })).getByText('Linsensuppe')
  expect(dialog.queryByRole('textbox', { name: 'Rezept suchen' })).toBeNull()
  expect(dialog.queryByRole('link', { name: 'Rezept öffnen' })).toBeNull()
  expect(foodly.searchRecipes).not.toHaveBeenCalled()
  await waitFor(() => expect(slotField().textContent).toBe('Abend'))
  expect(dialog.getByRole('radio', { name: 'Ich' }).getAttribute('aria-checked')).toBe('true')
  fireEvent.click(dialog.getByRole('button', { name: 'Einplanen' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(create).toHaveBeenCalledWith({ date: '2026-12-16', slotId: 3, recipeId: 5, servings: 4 })
  await screen.findByText('Eingeplant für Mi 16.12., Abend')
  fireEvent.click(screen.getByRole('button', { name: 'Ansehen' }))
  await screen.findByText('planner?view=week&date=2026-12-16')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 16, 9, 30))
  setCoarsePointer(false)
  vi.spyOn(foodly.mealPlan.slots, 'list').mockResolvedValue(mealSlots)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  network.offline = false
})

describe('RecipeDetail · Einplanen', () => {
  it('takes the slot’s standard servings, and keeps a count of one’s own', async () => {
    vi.spyOn(foodly.mealPlan.slots, 'list').mockResolvedValue(
      mealSlots.map((s) => ({ ...s, defaultServings: s.id === 3 ? 2 : null })),
    )
    const create = await renderDetail(VIEWER)
    fireEvent.click(screen.getByRole('button', { name: 'Einplanen' }))
    const servings = within(await screen.findByRole('group', { name: 'Portionen' }))
    // Once the slots are there.
    await servings.findByText('2')
    fireEvent.click(servings.getByRole('button', { name: 'Mehr Portionen' }))
    await chooseSlot('Mittag')
    servings.getByText('3')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Einplanen' }))
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ slotId: 2, servings: 3 })))
  })

  it('plans the recipe from the desktop header for today’s dinner and leads to that week', async () => {
    const create = await renderDetail(VIEWER)
    const button = screen.getByRole('button', { name: 'Einplanen' })
    // Between „Teilen“ and „Kopie erstellen“.
    const order = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(order.indexOf('Teilen')).toBe(order.indexOf('Einplanen') - 1)
    expect(order.indexOf('Auf Einkaufsliste')).toBe(order.indexOf('Einplanen') + 1)
    expect(order.indexOf('Kopie erstellen')).toBe(order.indexOf('Einplanen') + 2)
    fireEvent.click(button)
    await planAndSee(create)
  })

  it('sits in the ⋯ menu on phones and plans the same way', async () => {
    const create = await renderDetail(VIEWER, 390)
    // jsdom applies no media queries: the header icon is hidden on phones by its class.
    expect(screen.getByRole('button', { name: 'Einplanen' }).className.split(/\s+/)).toContain('phone:hidden')
    fireEvent.click(await menuItem())
    await planAndSee(create)
  })

  it('is disabled offline in the header, with the hint', async () => {
    network.offline = true
    await renderDetail(VIEWER)
    const button = screen.getByRole('button', { name: 'Einplanen' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Einplanen ist offline nicht möglich.',
    )
    fireEvent.click(button)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('disables the phone menu entry offline', async () => {
    network.offline = true
    await renderDetail(VIEWER, 390)
    const item = await menuItem()
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(item.getAttribute('aria-describedby') ?? '')).toBeTruthy()
    expect(document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Einplanen ist offline nicht möglich.',
    )
    fireEvent.click(item)
    // Only the menu's own sheet, no „Einplanen“ dialog.
    expect(screen.getAllByRole('dialog')).toEqual([item.closest('[role=dialog]')])
  })

  it('returns focus to the header button, or to ⋯ when opened from the menu', async () => {
    await renderDetail(VIEWER)
    const button = screen.getByRole('button', { name: 'Einplanen' })
    button.focus()
    fireEvent.click(button)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(button))

    setViewport(390)
    fireEvent.click(await menuItem())
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Weitere Aktionen' })))
  })

  it('keeps the recipe when the plan switches to a group', async () => {
    await renderDetail(VIEWER)
    vi.mocked(foodly.listGroups).mockResolvedValue([{ id: 4, name: 'WG', owner: 1, members: [2] }])
    fireEvent.click(screen.getByRole('button', { name: 'Einplanen' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.click(await dialog.findByRole('radio', { name: 'WG' }))
    within(dialog.getByRole('group', { name: 'Rezept' })).getByText('Linsensuppe')
    expect((dialog.getByRole('button', { name: 'Einplanen' }) as HTMLButtonElement).disabled).toBe(false)
  })
})
