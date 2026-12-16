import { act, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeEditorRoute } from './App'
import { AppShell } from './components/shell/AppShell'
import { RecipeList } from './pages/RecipeList'
import { RecipeDetail } from './pages/RecipeDetail'
import { Home } from './pages/Home'
import { ThemeProvider } from './theme/ThemeProvider'
import { TimerProvider } from './timers/TimerProvider'
import { foodly } from './api'
import { useRequest } from './hooks/useRequest'
import { setViewport } from './test/viewport'
import type { Recipe } from './api/protocol'
import { lazyPageLoaded } from './test/lazyRoutes'
import { fieldText } from './test/tagField'

// The category row has its own tests (RecipeDetail.categories); here it would only need more catalog mocks.
vi.mock('./components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))

// Shell and page together: the header shows the title, the page owns the one h1. jsdom applies no CSS, so
// "visible once" means: once in the header, and in the page only as the sr-only h1. The sidebar's nav
// links carry the same words, but they are links, not titles, so the checks stay inside header and main.

vi.mock('./catalog/CatalogProvider', () => ({
  useCategoryWriter: () => ({ patch: () => true, refresh: () => {}, reorder: async () => {} }),
  useRefreshCategories: () => () => {},
  useCurrentUserId: () => 1,
  useMe: () => ({ id: 1, name: 'Kolja', profilePicture: null }),
  useUser: () => undefined,
  useUserLookup: () => ({ user: undefined, unknown: false }),
  useUsers: () => [],
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useCategories: () => {
    const req = useRequest(() => foodly.listCategories(), [])
    return { list: req.data ?? [], status: req.status }
  },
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
    name: 'Pancakes',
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

const never = () => new Promise<never>(() => {})

// Flushes the sidebar's category request, so nothing updates after the assertions.
async function renderAt(entry: string) {
  render(
    <ThemeProvider>
      <TooltipProvider>
        <TimerProvider userId={1}>
          <MemoryRouter useTransitions={false} initialEntries={[entry]}>
            <AppShell>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/recipes" element={<RecipeList />} />
                <Route path="/recipes/new" element={<RecipeEditorRoute />} />
                <Route path="/recipes/:id" element={<RecipeDetail />} />
                <Route path="/recipes/:id/edit" element={<RecipeEditorRoute />} />
              </Routes>
            </AppShell>
          </MemoryRouter>
        </TimerProvider>
      </TooltipProvider>
    </ThemeProvider>,
  )
  await act(async () => {})
  await lazyPageLoaded()
}

const h1s = () => screen.getAllByRole('heading', { level: 1 })

function expectTitleOnce(title: string) {
  expect(within(screen.getByRole('banner')).getAllByText(title)).toHaveLength(1)
  const inPage = within(screen.getByRole('main')).getAllByText(title)
  expect(inPage).toHaveLength(1)
  expect(inPage[0].tagName).toBe('H1')
  expect(inPage[0].classList.contains('sr-only')).toBe(true)
}

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(foodly, 'listCategories').mockResolvedValue([])
  vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [recipe()], cursor: null })
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
  vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
  vi.spyOn(foodly, 'createRecipe').mockResolvedValue(recipe())
})

afterEach(() => {
  vi.restoreAllMocks()
  setViewport(1024)
})

describe('page title shown once', () => {
  it('list: title only in the header', async () => {
    await renderAt('/recipes?group=0')
    await screen.findByText('Pancakes')
    expectTitleOnce('Rezepte')
    expect(h1s()).toHaveLength(1)
  })

  it('new recipe: title only in the header', async () => {
    await renderAt('/recipes/new')
    expectTitleOnce('Neues Rezept')
    expect(h1s()).toHaveLength(1)
  })

  it('edit recipe: title only in the header', async () => {
    await renderAt('/recipes/5/edit')
    await waitFor(() => expect(fieldText(screen.getByLabelText('Titel'))).toBe('Pancakes'))
    expectTitleOnce('Rezept bearbeiten')
    expect(h1s()).toHaveLength(1)
  })

  it('list on the phone: title only in the header', async () => {
    setViewport(375)
    await renderAt('/recipes?group=0')
    await screen.findByText('Pancakes')
    expect(screen.queryByRole('complementary', { name: 'Seitenleiste' })).toBeNull()
    expectTitleOnce('Rezepte')
    expect(h1s()).toHaveLength(1)
  })
})

// Start greets in a visible h1 instead of repeating its title, so it has its own check.
describe('start page title', () => {
  it('desktop: "Start" in the header, the greeting as the one h1', async () => {
    await renderAt('/')
    expect(within(screen.getByRole('banner')).getAllByText('Start')).toHaveLength(1)
    expect(within(screen.getByRole('main')).queryByText('Start')).toBeNull()
    expect(h1s()).toHaveLength(1)
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('Hallo Kolja')
  })

  it('phone: the wordmark in the header instead of a title', async () => {
    setViewport(375)
    await renderAt('/')
    const banner = within(screen.getByRole('banner'))
    banner.getByText('Foodly')
    expect(banner.queryByText('Start')).toBeNull()
    expect(h1s()).toHaveLength(1)
  })
})

describe('exactly one h1', () => {
  it('list while loading', async () => {
    vi.mocked(foodly.searchRecipes).mockImplementation(never)
    await renderAt('/recipes?group=0')
    expect(h1s()).toHaveLength(1)
  })

  it('list on error', async () => {
    vi.mocked(foodly.searchRecipes).mockRejectedValue(new Error('Server weg'))
    await renderAt('/recipes?group=0')
    await screen.findByText('Server weg')
    expect(h1s()).toHaveLength(1)
  })

  it('editor while loading', async () => {
    vi.mocked(foodly.getRecipe).mockImplementation(never)
    await renderAt('/recipes/5/edit')
    expect(screen.queryByLabelText('Titel')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Rezept bearbeiten' })).toBeTruthy()
    expect(h1s()).toHaveLength(1)
  })

  it('editor on error', async () => {
    vi.mocked(foodly.getRecipe).mockRejectedValue(new Error('nicht da'))
    await renderAt('/recipes/5/edit')
    await screen.findByText('Rezept konnte nicht geladen werden')
    expect(h1s()).toHaveLength(1)
    expect(document.body.textContent).not.toContain('nicht da')
  })

  it('editor without edit rights', async () => {
    vi.mocked(foodly.getRecipe).mockResolvedValue(recipe({ owner: 2, viewers: [1] }))
    await renderAt('/recipes/5/edit')
    await screen.findByText('Kein Zugriff')
    expect(h1s()).toHaveLength(1)
  })

  it('detail on error', async () => {
    vi.mocked(foodly.getRecipe).mockRejectedValue(new Error('nicht da'))
    await renderAt('/recipes/5')
    await screen.findByText('Rezept konnte nicht geladen werden')
    expect(h1s()).toHaveLength(1)
    expect(document.body.textContent).not.toContain('nicht da')
    // AC 3 on the real route: the origin keeps its full label, no %-cap that cut it to „R…“ (#268).
    const origin = within(screen.getByRole('banner')).getByRole('link', { name: 'Rezepte' })
    expect(origin.className.split(/\s+/)).toContain('max-w-60')
    expect(origin.className).not.toContain('max-w-[45%]')
  })

  it('detail keeps the recipe name as its h1', async () => {
    await renderAt('/recipes/5')
    await screen.findByRole('heading', { level: 1, name: 'Pancakes' })
    expect(h1s()).toHaveLength(1)
  })
})
