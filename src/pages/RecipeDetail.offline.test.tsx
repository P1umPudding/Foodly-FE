import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import { saveOfflineSettings, DEFAULT_OFFLINE_SETTINGS } from '../api/offline'
import type { Recipe } from '../api/protocol'

// The category row has its own tests (RecipeDetail.categories); here it would only need more catalog mocks.
vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))

// Desktop: the toggles sit in the action row there, so „Offline behalten“ and the owner's „Löschen“ are the only
// header extras; ⋯ only exists when both are there (#520).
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
  useCategories: () => ({ list: [], status: 'ready' }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => refreshCategories,
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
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
    await renderDetail(recipe({ owner: 2, viewers: [1] }))
    openMenu()
    await screen.findByRole('menu')
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Offline behalten' })).toBeNull()
  })

  it('gives a viewer „Offline behalten“ behind ⋯, next to „Aus meiner Liste entfernen“ (#544)', async () => {
    saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true })
    vi.spyOn(foodly.offline, 'isPinned').mockResolvedValue(false)
    const setPinned = vi.spyOn(foodly.offline, 'setPinned').mockResolvedValue()
    const r = recipe({ owner: 2, viewers: [1] })
    await renderDetail(r)

    expect(screen.queryByRole('button', { name: 'Offline behalten' })).toBeNull()
    openMenu()
    const item = await screen.findByRole('menuitemcheckbox', { name: 'Offline behalten' })
    expect(screen.getByRole('menuitem', { name: 'Aus meiner Liste entfernen' })).toBeTruthy()
    fireEvent.click(item)
    expect(setPinned).toHaveBeenCalledWith(r, true)
    await waitFor(() =>
      expect(screen.getByRole('menuitemcheckbox', { name: 'Offline behalten' }).getAttribute('aria-checked')).toBe(
        'true',
      ),
    )
  })

  it("pins the recipe from the owner's ⋯ menu, next to „Löschen“", async () => {
    saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true })
    vi.spyOn(foodly.offline, 'isPinned').mockResolvedValue(false)
    const setPinned = vi.spyOn(foodly.offline, 'setPinned').mockResolvedValue()
    const r = recipe({ owner: 1 })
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

describe('RecipeDetail ⋯ with „Löschen“ and „Offline behalten“', () => {
  it('returns focus to ⋯ when the delete dialog closes', async () => {
    saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true })
    vi.spyOn(foodly.offline, 'isPinned').mockResolvedValue(false)
    await renderDetail(recipe({ owner: 1 }))
    openMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Löschen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Weitere Aktionen' })))
  })
})

describe('RecipeDetail „Als Datei exportieren“ (#646)', () => {
  it.each([
    ['owner', 1],
    ['viewer', 2],
  ])('opens the export with this recipe picked for the %s; focus returns to ⋯', async (_, owner) => {
    const r = recipe({ owner, viewers: owner === 1 ? [] : [1] })
    vi.spyOn(foodly, 'listRecipesForExport').mockResolvedValue([r])
    await renderDetail(r)
    openMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Als Datei exportieren' }))
    await screen.findByRole('dialog', { name: 'Rezepte exportieren' }, { timeout: 5000 })
    expect(screen.getByRole('radio', { name: 'Bestimmte' }).getAttribute('aria-checked')).toBe('true')
    expect(await screen.findByText('1 ausgewählt')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Weitere Aktionen' })))
  })
})
