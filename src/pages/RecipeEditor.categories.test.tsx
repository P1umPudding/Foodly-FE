// Categories in the editor of a new recipe (#637): picked locally, assigned after Anlegen with the real (or, offline,
// the temp) id, and through the catalog so list and sidebar sort the recipe in without a reload.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider, toast } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeEditor } from './RecipeEditor'
import { foodly } from '../api'
import { firstFreeColor } from '../lib/categoryColor'
import { setViewport } from '../test/viewport'
import type { Recipe, UserCategory } from '../api/protocol'
import { typeText } from '../test/tagField'

const navigate = vi.fn()
vi.mock('react-router', () => ({
  useParams: () => ({}),
  useNavigate: () => navigate,
  useLocation: () => ({ key: 'default', pathname: '/recipes/new', search: '', hash: '', state: null }),
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => <a href={to}>{children}</a>,
}))

// The catalog as list and sidebar read it: the writer's patches land here.
const catalog = vi.hoisted(() => ({ list: [] as UserCategory[] }))
vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: catalog.list, status: 'ready', error: null, retry: () => {} }),
  useCategoryWriter: () => ({
    patch: (change: (list: UserCategory[]) => UserCategory[]) => {
      catalog.list = change(catalog.list)
      return true
    },
    refresh: () => {},
    reorder: async () => {},
  }),
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useTag: () => undefined,
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useIngredient: () => undefined,
  useCurrentUserId: () => 1,
}))

function category(id: number, recipes: number[], name = `K${id}`): UserCategory {
  return { id, user: 1, name, recipes, order: null, color: '#16a34a', colorLight: null, colorDark: null }
}

function created(id: number): Recipe {
  return {
    id,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    rating: [],
    name: 'Neu',
    tags: [],
    source: null,
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: null,
    sizeText: null,
    notes: [],
    mainImage: null,
    images: [],
    sections: [],
  }
}

const view = () =>
  render(
    <TooltipProvider>
      <RecipeEditor />
    </TooltipProvider>,
  )
const openPanel = () => fireEvent.click(screen.getByRole('button', { name: 'Kategorie' }))
const tick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }))
const anlegen = () => {
  typeText(screen.getByLabelText('Titel'), 'Neu')
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
}
const field = () => screen.getByRole('group', { name: 'Kategorien' })

let setRecipes: ReturnType<typeof vi.spyOn>
let maxInFlight = 0

beforeEach(() => {
  setViewport(1200)
  catalog.list = [category(7, [3], 'Suppen'), category(8, [], 'Schnell'), category(9, [4], 'Party')]
  vi.spyOn(foodly, 'listCategories').mockImplementation(async () => catalog.list)
  maxInFlight = 0
  let inFlight = 0
  setRecipes = vi.spyOn(foodly, 'setCategoryRecipes').mockImplementation(async (id, recipeIds) => {
    maxInFlight = Math.max(maxInFlight, ++inFlight)
    await new Promise((r) => setTimeout(r, 5))
    inFlight--
    return { ...catalog.list.find((c) => c.id === id)!, recipes: recipeIds }
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  navigate.mockReset()
})

describe('RecipeEditor · Kategorien beim Anlegen', () => {
  it('assigns the two picked categories after Anlegen; the catalog has the recipe in both at once', async () => {
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue(created(42))
    view()

    openPanel()
    tick('Suppen')
    tick('Schnell')
    // Nothing is written before Anlegen.
    expect(setRecipes).not.toHaveBeenCalled()
    expect(within(field()).getByText('Suppen')).toBeTruthy()
    expect(within(field()).getByText('Schnell')).toBeTruthy()

    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/42', { replace: true }))
    expect(setRecipes).toHaveBeenCalledTimes(2)
    expect(setRecipes).toHaveBeenCalledWith(7, [3, 42])
    expect(setRecipes).toHaveBeenCalledWith(8, [42])
    // Categories are not part of the recipe body.
    expect(foodly.createRecipe).toHaveBeenCalledWith(expect.not.objectContaining({ categories: expect.anything() }))
    expect(catalog.list.filter((c) => c.recipes.includes(42)).map((c) => c.id)).toEqual([7, 8])
    // One after another: offline, each write rewrites the whole stored category list.
    expect(maxInFlight).toBe(1)
  })

  it('offline: the assignment goes out with the temp id the create returned', async () => {
    // Offline, createRecipe answers with the temp id and setCategoryRecipes queues; the queue swaps the id after the
    // upload (queue.test.ts, „an offline-created recipe gets the real id everywhere“).
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue(created(-1))
    view()

    openPanel()
    tick('Party')
    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/-1', { replace: true }))
    expect(setRecipes).toHaveBeenCalledExactlyOnceWith(9, [4, -1])
  })

  it('a ✕ on a chip takes the category off the pick again', async () => {
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue(created(42))
    view()

    openPanel()
    tick('Suppen')
    tick('Schnell')
    fireEvent.click(screen.getByRole('button', { name: 'Suppen entfernen' }))
    expect(within(field()).queryByText('Suppen')).toBeNull()

    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(setRecipes).toHaveBeenCalledExactlyOnceWith(8, [42])
  })

  it('a discarded new recipe gets no assignment and sends no category request, except the one created by „+“', async () => {
    const create = vi.spyOn(foodly, 'createCategory').mockResolvedValue(category(10, [], 'Neu dazu'))
    const { unmount } = view()

    openPanel()
    tick('Suppen')
    fireEvent.change(screen.getByRole('textbox', { name: 'Neue Kategorie' }), { target: { value: 'Neu dazu' } })
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Kategorien' })).getByRole('button', { name: 'Anlegen' }))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    unmount()

    expect(foodly.listCategories).not.toHaveBeenCalled()
    expect(setRecipes).not.toHaveBeenCalled()
  })

  it('„+ Kategorie“ creates the category in the first free colour and picks it', async () => {
    const list = catalog.list
    const create = vi.spyOn(foodly, 'createCategory').mockResolvedValue(category(10, [], 'Neu dazu'))
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue(created(42))
    view()

    openPanel()
    fireEvent.change(screen.getByRole('textbox', { name: 'Neue Kategorie' }), { target: { value: 'Neu dazu' } })
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Kategorien' })).getByRole('button', { name: 'Anlegen' }))

    await waitFor(() => expect(within(field()).getByText('Neu dazu')).toBeTruthy())
    expect(create).toHaveBeenCalledWith({
      name: 'Neu dazu',
      color: firstFreeColor(list),
      colorLight: null,
      colorDark: null,
    })
    expect(screen.getByRole('checkbox', { name: 'Neu dazu', checked: true })).toBeTruthy()

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    anlegen()
    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(setRecipes).toHaveBeenCalledExactlyOnceWith(10, [42])
  })

  it('says so when the categories could not be assigned, and still opens the recipe', async () => {
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue(created(42))
    setRecipes.mockRejectedValue(new Error('down'))
    const error = vi.spyOn(toast, 'error')
    view()

    openPanel()
    tick('Suppen')
    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/42', { replace: true }))
    expect(error).toHaveBeenCalledWith('Rezept angelegt, Kategorien konnten nicht zugeordnet werden.')
  })
})
