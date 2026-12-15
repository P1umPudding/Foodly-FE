import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import { saveOfflineSettings, DEFAULT_OFFLINE_SETTINGS } from '../api/offline'
import type { Recipe } from '../api/protocol'

// The category row has its own tests (RecipeDetail.categories); here it would only need more catalog mocks.
vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))

// Desktop: there ⋯ only exists for the owner, so a viewer's menu comes from offline mode alone.
vi.mock('../hooks/useIsDesktop', () => ({ useIsDesktop: () => true }))

const navigate = vi.fn()
vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  useLocation: () => ({ key: 'default' }),
  useParams: () => ({ id: '5' }),
  useNavigate: () => navigate,
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))

const refreshCategories = vi.hoisted(() => vi.fn())
vi.mock('../catalog/CatalogProvider', () => ({
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => refreshCategories,
  useTags: () => ({ byId: {}, status: 'ready' }),
  useCurrentUserId: () => 1,
  useUsers: () => [],
}))

function recipe(over: Partial<Recipe> = {}): Recipe {
  return {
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
    sizeNumber: null,
    sizeText: null,
    notes: [],
    mainImage: null,
    images: [],
    sections: [],
    ...over,
  }
}

async function renderDetail(r: Recipe) {
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(r)
  render(
    <TooltipProvider>
      <RecipeDetail />
    </TooltipProvider>,
  )
  await waitFor(() => screen.getByRole('heading', { name: r.name }))
}

const openMenu = () => fireEvent.keyDown(screen.getByRole('button', { name: 'Weitere Aktionen' }), { key: 'Enter' })

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('RecipeDetail „Offline behalten“', () => {
  it('is not offered while offline mode is off', async () => {
    await renderDetail(recipe({ owner: 2 }))
    expect(screen.queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull()
  })

  it('pins the recipe from the ⋯ menu, also for viewers', async () => {
    saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true })
    vi.spyOn(foodly.offline, 'isPinned').mockResolvedValue(false)
    const setPinned = vi.spyOn(foodly.offline, 'setPinned').mockResolvedValue()
    const r = recipe({ owner: 2 })
    await renderDetail(r)

    openMenu()
    const item = await screen.findByRole('menuitemcheckbox', { name: 'Offline behalten' })
    expect(item.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(item)
    expect(setPinned).toHaveBeenCalledWith(r, true)
    await waitFor(() =>
      expect(screen.getByRole('menuitemcheckbox', { name: 'Offline behalten' }).getAttribute('aria-checked')).toBe(
        'true',
      ),
    )
  })
})
