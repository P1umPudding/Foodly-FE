import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import type { Recipe } from '../api/protocol'

// The category row has its own tests (RecipeDetail.categories); here it would only need more catalog mocks.
vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))

const navigate = vi.fn()
const params = vi.hoisted(() => ({ id: '5' }))
vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  useLocation: () => ({ key: 'default' }),
  useParams: () => ({ id: params.id }),
  useNavigate: () => navigate,
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))

// RecipeDetail renders TagText/TagChips (catalog) and an un-provisioned Tooltip
// (the "Abhaken" toggle) outside of the app root, so both contexts need a stand-in.
const refreshCategories = vi.hoisted(() => vi.fn())
vi.mock('../catalog/CatalogProvider', () => ({
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => refreshCategories,
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCurrentUserId: () => 1,
  useUsers: () => [],
}))

function recipe(id: number): Recipe {
  return {
    id,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'Base',
    tags: [],
    source: null,
    rating: [],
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

afterEach(() => {
  vi.restoreAllMocks()
  navigate.mockReset()
  refreshCategories.mockClear()
  params.id = '5'
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('RecipeDetail clone', () => {
  it('copies the recipe and navigates to the new one', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(5))
    vi.spyOn(foodly, 'copyRecipe').mockResolvedValue(recipe(99))

    render(
      <TooltipProvider>
        <RecipeDetail />
      </TooltipProvider>,
    )
    await waitFor(() => screen.getByText('Base'))

    fireEvent.click(screen.getByRole('button', { name: /kopie erstellen/i }))

    await waitFor(() => expect(foodly.copyRecipe).toHaveBeenCalledWith(5))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/99'))
    expect(refreshCategories).toHaveBeenCalledTimes(1)
  })

  it('leaves the categories alone when the copy fails', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(5))
    vi.spyOn(foodly, 'copyRecipe').mockRejectedValue(new Error('Kaputt'))

    render(
      <TooltipProvider>
        <RecipeDetail />
      </TooltipProvider>,
    )
    await waitFor(() => screen.getByText('Base'))

    fireEvent.click(screen.getByRole('button', { name: /kopie erstellen/i }))

    await screen.findByText('Kaputt')
    expect(refreshCategories).not.toHaveBeenCalled()
  })

  // #453: a slow copy must not pull back someone who has moved on meanwhile.
  it('stays put when the copy arrives after leaving the page', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(5))
    const copy = deferred<Recipe>()
    vi.spyOn(foodly, 'copyRecipe').mockReturnValue(copy.promise)

    const { unmount } = render(
      <TooltipProvider>
        <RecipeDetail />
      </TooltipProvider>,
    )
    await waitFor(() => screen.getByText('Base'))
    fireEvent.click(screen.getByRole('button', { name: /kopie erstellen/i }))
    await waitFor(() => expect(foodly.copyRecipe).toHaveBeenCalledWith(5))

    unmount()
    copy.resolve(recipe(99))

    await waitFor(() => expect(refreshCategories).toHaveBeenCalledTimes(1))
    expect(navigate).not.toHaveBeenCalled()
  })

  it('stays on the other recipe when the copy arrives after a switch', async () => {
    vi.spyOn(foodly, 'getRecipe').mockImplementation((id) => Promise.resolve(recipe(id)))
    const copy = deferred<Recipe>()
    vi.spyOn(foodly, 'copyRecipe').mockReturnValue(copy.promise)

    // A fresh element per render: an identical one would let React skip the re-render.
    const ui = () => (
      <TooltipProvider>
        <RecipeDetail />
      </TooltipProvider>
    )
    const { rerender } = render(ui())
    await waitFor(() => screen.getByText('Base'))
    fireEvent.click(screen.getByRole('button', { name: /kopie erstellen/i }))
    await waitFor(() => expect(foodly.copyRecipe).toHaveBeenCalledWith(5))

    params.id = '6'
    rerender(ui())
    await waitFor(() => expect(foodly.getRecipe).toHaveBeenCalledWith(6))
    copy.resolve(recipe(99))

    await waitFor(() => expect(refreshCategories).toHaveBeenCalledTimes(1))
    expect(navigate).not.toHaveBeenCalled()
  })
})
