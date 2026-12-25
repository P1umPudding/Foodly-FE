// „Auf Einkaufsliste“ in the recipe detail (#826): the size set there, the target list, and creating the first one.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useParams } from 'react-router'
import { Toaster, TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openResponsiveMenu } from '../test/menu'
import { RecipeDetail } from './RecipeDetail'
import { ApiError, foodly } from '../api'
import type { Recipe, ShoppingList } from '../api/protocol'
import { rememberLastList, toSummary } from '../shopping/lists'
import { forgetDoubts } from '../shopping/sendItems'
import { setCoarsePointer, setViewport } from '../test/viewport'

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

const suppe: Recipe = {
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
  sections: [
    {
      id: 1,
      name: null,
      steps: [],
      ingredients: [{ id: 1, amount: '400', amountPrefix: null, unit: 'g', text: 'Linsen', ingredient: null }],
    },
  ] as unknown as Recipe['sections'],
}
const list = (id: number, name: string): ShoppingList => ({
  id,
  name,
  groupId: null,
  version: 1,
  createdBy: 1,
  updatedAt: '',
  items: [],
})

function ListStub() {
  return <p>Liste {useParams().id}</p>
}
async function renderDetail(lists: ShoppingList[], { width = 1280, url = '/recipes/5', recipe = suppe } = {}) {
  setViewport(width)
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe)
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
  vi.spyOn(foodly.shopping, 'lists').mockResolvedValue(lists.map(toSummary))
  vi.spyOn(foodly.shopping, 'getLive').mockImplementation(async (id) => list(id, 'x'))
  vi.spyOn(foodly.shopping, 'addItems').mockImplementation(async (id) => ({ ...list(id, 'x'), version: 2 }))
  render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={[url]}>
        <Routes>
          <Route path="/recipes/:id" element={<RecipeDetail />} />
          <Route path="/shopping/:id" element={<ListStub />} />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </TooltipProvider>,
  )
  await screen.findByRole('heading', { name: 'Linsensuppe' })
}
const dialog = async () => within(await screen.findByRole('dialog', { name: 'Auf Einkaufsliste' }))

beforeEach(() => {
  localStorage.clear()
  forgetDoubts()
  network.offline = false
  setCoarsePointer(false)
})
afterEach(() => vi.restoreAllMocks())

describe('RecipeDetail · Auf Einkaufsliste', () => {
  it('sends the amounts of the size set here to the list opened last, and leads there', async () => {
    rememberLastList(1, 8)
    await renderDetail([list(7, 'Baumarkt'), list(8, 'Woche')])
    fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))
    fireEvent.click(screen.getByRole('button', { name: 'Auf Einkaufsliste' }))
    const d = await dialog()
    await waitFor(() => expect(d.getByRole('combobox', { name: 'Liste' }).textContent).toBe('Woche'))
    fireEvent.click(d.getByRole('button', { name: '1 Artikel hinzufügen' }))
    await screen.findByText('1 Artikel hinzugefügt')
    expect(foodly.shopping.addItems).toHaveBeenCalledWith(8, [{ name: 'Linsen', amount: 500, unit: 'g', recipeId: 5 }])
    fireEvent.click(screen.getByRole('button', { name: 'Ansehen' }))
    await screen.findByText('Liste 8')
  })

  it('sends a recipe without portions with the multiplier set here (#889)', async () => {
    await renderDetail([list(7, 'Baumarkt')], { recipe: { ...suppe, sizeNumber: null, sizeText: '1 Topf' } })
    fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))
    fireEvent.click(screen.getByRole('button', { name: 'Auf Einkaufsliste' }))
    const d = await dialog()
    await waitFor(() => expect(d.getByRole('combobox', { name: 'Liste' }).textContent).toBe('Baumarkt'))
    fireEvent.click(d.getByRole('button', { name: '1 Artikel hinzufügen' }))
    await screen.findByText('1 Artikel hinzugefügt')
    expect(foodly.shopping.addItems).toHaveBeenCalledWith(7, [{ name: 'Linsen', amount: 600, unit: 'g', recipeId: 5 }])
  })

  it('creates a list when there is none, and only once', async () => {
    await renderDetail([])
    const create = vi.spyOn(foodly.shopping, 'create').mockResolvedValue(list(9, 'Samstag'))
    vi.mocked(foodly.shopping.addItems).mockRejectedValueOnce(new ApiError('kaputt', 400, 'BAD_REQUEST'))
    fireEvent.click(screen.getByRole('button', { name: 'Auf Einkaufsliste' }))
    const d = await dialog()
    fireEvent.change(await d.findByRole('textbox', { name: 'Neue Liste' }), { target: { value: ' Samstag ' } })
    fireEvent.click(d.getByRole('button', { name: '1 Artikel hinzufügen' }))
    await d.findByRole('alert')
    fireEvent.click(d.getByRole('button', { name: '1 Artikel hinzufügen' }))
    await screen.findByText('1 Artikel hinzugefügt')
    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith({ name: 'Samstag' })
  })

  it('goes on with another list when the chosen one is gone', async () => {
    await renderDetail([list(7, 'Baumarkt'), list(8, 'Woche')])
    vi.mocked(foodly.shopping.getLive).mockRejectedValueOnce(new ApiError('weg', 404, 'NOT_FOUND'))
    fireEvent.click(screen.getByRole('button', { name: 'Auf Einkaufsliste' }))
    const d = await dialog()
    await waitFor(() => expect(d.getByRole('combobox', { name: 'Liste' }).textContent).toBe('Baumarkt'))
    fireEvent.click(d.getByRole('button', { name: '1 Artikel hinzufügen' }))
    expect((await d.findByRole('alert')).textContent).toBe('Diese Liste gibt es nicht mehr.')
    expect(d.getByRole('combobox', { name: 'Liste' }).textContent).toBe('Woche')
  })

  it('stays with the list a part went to, whatever another tab opens', async () => {
    rememberLastList(1, 7)
    await renderDetail([list(7, 'Baumarkt'), list(8, 'Woche')])
    vi.mocked(foodly.shopping.addItems).mockRejectedValueOnce(new ApiError('Gateway', 502, 'HTTP'))
    fireEvent.click(screen.getByRole('button', { name: 'Auf Einkaufsliste' }))
    const d = await dialog()
    await waitFor(() => expect(d.getByRole('combobox', { name: 'Liste' }).textContent).toBe('Baumarkt'))
    fireEvent.click(d.getByRole('button', { name: '1 Artikel hinzufügen' }))
    await d.findByRole('alert')
    rememberLastList(1, 8)
    fireEvent.click(d.getByRole('checkbox', { name: 'Linsen' }))
    expect(d.getByRole('combobox', { name: 'Liste' }).textContent).toBe('Baumarkt')
  })

  it('looks again after an unclear answer instead of creating a second list', async () => {
    await renderDetail([])
    const create = vi.spyOn(foodly.shopping, 'create').mockRejectedValueOnce(new ApiError('Gateway', 504, 'HTTP'))
    fireEvent.click(screen.getByRole('button', { name: 'Auf Einkaufsliste' }))
    const d = await dialog()
    await d.findByRole('textbox', { name: 'Neue Liste' })
    vi.mocked(foodly.shopping.lists).mockResolvedValue([toSummary(list(9, 'Einkaufsliste'))])
    fireEvent.click(d.getByRole('button', { name: '1 Artikel hinzufügen' }))
    await d.findByRole('combobox', { name: 'Liste' })
    fireEvent.click(d.getByRole('button', { name: '1 Artikel hinzufügen' }))
    await screen.findByText('1 Artikel hinzugefügt')
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('sits in the ⋯ menu on phones and gives the focus back to it', async () => {
    await renderDetail([list(7, 'Baumarkt')], { width: 390 })
    const menu = screen.getByRole('button', { name: 'Weitere Aktionen' })
    void openResponsiveMenu(menu)
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Auf Einkaufsliste' }))
    const d = await dialog()
    fireEvent.click(d.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(document.activeElement).toBe(menu))
  })

  it('is off offline and says why', async () => {
    network.offline = true
    await renderDetail([])
    const button = screen.getByRole('button', { name: 'Auf Einkaufsliste' })
    fireEvent.click(button)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Auf die Einkaufsliste setzen ist offline nicht möglich.',
    )
  })
})
