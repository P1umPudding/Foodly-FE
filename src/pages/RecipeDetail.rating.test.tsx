import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import type { Recipe } from '../api/protocol'

// The category row has its own tests (RecipeDetail.categories); here it would only need more catalog mocks.
vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))

vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  useLocation: () => ({ key: 'default' }),
  useParams: () => ({ id: '5' }),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))

vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready' }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => () => {},
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCurrentUserId: () => 1,
  useUsers: () => [],
}))

function recipe(rating: Recipe['rating']): Recipe {
  return {
    id: 5,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'Base',
    tags: [],
    source: null,
    rating,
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

afterEach(() => vi.restoreAllMocks())

describe('RecipeDetail rating', () => {
  it('offers a first rating and shows the saved one without a reload', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe([]))
    vi.spyOn(foodly, 'setMyRating').mockResolvedValue(recipe([{ user: 1, rating: 5 }]))

    render(
      <TooltipProvider>
        <RecipeDetail />
      </TooltipProvider>,
    )
    fireEvent.click(await screen.findByText('Bewerten'))
    fireEvent.keyDown(await screen.findByRole('slider', { name: 'Deine Bewertung' }), { key: 'End' })

    await waitFor(() => expect(screen.queryByText('Bewerten')).toBeNull())
    expect(foodly.setMyRating).toHaveBeenCalledWith(expect.anything(), 5)
    expect(screen.getByRole('button', { name: 'Bewertung 5,0 von 5' })).toBeTruthy()
    expect(foodly.getRecipe).toHaveBeenCalledTimes(1)
  })
})

describe('RecipeDetail control row', () => {
  it('gives „Abhaken“ a 40 px tap target on phones, 30 px on desktop', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe([]))

    render(
      <TooltipProvider>
        <RecipeDetail />
      </TooltipProvider>,
    )
    const toggle = await screen.findByRole('button', { name: 'Zutaten abhaken' })
    expect(toggle.classList.contains('size-7.5')).toBe(true)
    expect(toggle.classList.contains('phone:size-10')).toBe(true)
  })

  it('switches „Abhaken“ via aria-pressed, which carries the on-state look', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe([]))

    render(
      <TooltipProvider>
        <RecipeDetail />
      </TooltipProvider>,
    )
    const toggle = await screen.findByRole('button', { name: 'Zutaten abhaken' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(toggle.classList.contains('aria-pressed:border-foreground')).toBe(true)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
  })
})
