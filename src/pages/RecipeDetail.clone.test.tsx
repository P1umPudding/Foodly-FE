import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openResponsiveMenu } from '../test/menu'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import type { Recipe } from '../api/protocol'
import { setViewport } from '../test/viewport'

// #542: „Kopie erstellen“ only opens the editor with a draft of the recipe; nothing is created here.

// The category row has its own tests (RecipeDetail.categories); here it would only need more catalog mocks.
vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))
vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready' }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => () => {},
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCurrentUserId: () => 1,
  useUsers: () => [],
}))

const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../hooks/useOffline', async (original) => ({
  ...(await original<typeof import('../hooks/useOffline')>()),
  useOffline: () => network.offline,
}))

const OWNER = { owner: 1 }
const EDITOR = { owner: 2, editors: [1] }
const VIEWER = { owner: 2, viewers: [1] }

function recipe(over: Partial<Recipe> = {}): Recipe {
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

function NewRecipe() {
  const { search } = useLocation()
  return <p>editor{search}</p>
}

async function renderDetail(over: Partial<Recipe>, width = 1280) {
  setViewport(width)
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(over))
  const copy = vi.spyOn(foodly, 'copyRecipe')
  render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={['/recipes/5']}>
        <Routes>
          <Route path="/recipes/:id" element={<RecipeDetail />} />
          <Route path="/recipes/new" element={<NewRecipe />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  )
  await screen.findByRole('heading', { name: 'Base' })
  return copy
}

// Radix opens the menu on keyDown, not on click.
async function menuItem() {
  void openResponsiveMenu(screen.getByRole('button', { name: 'Weitere Aktionen' }))
  return within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Kopie erstellen' })
}

afterEach(() => {
  vi.restoreAllMocks()
  network.offline = false
})

describe('RecipeDetail · Kopie erstellen', () => {
  it.each([
    ['owner', OWNER],
    ['editor', EDITOR],
    ['viewer', VIEWER],
  ])('opens the editor with a draft of the recipe for the %s, without creating anything', async (_, role) => {
    const copy = await renderDetail(role)

    fireEvent.click(screen.getByRole('button', { name: 'Kopie erstellen' }))

    await screen.findByText('editor?copyOf=5')
    expect(copy).not.toHaveBeenCalled()
  })

  it.each([
    ['owner', OWNER],
    ['editor', EDITOR],
    ['viewer', VIEWER],
  ])('sits in the ⋯ menu on phones for the %s', async (_, role) => {
    await renderDetail(role, 390)

    // jsdom applies no media queries: the header icon is hidden on phones by its class.
    expect(screen.getByRole('button', { name: 'Kopie erstellen' }).className.split(/\s+/)).toContain('phone:hidden')
    fireEvent.click(await menuItem())

    await screen.findByText('editor?copyOf=5')
  })

  it('is disabled offline, with the hint', async () => {
    network.offline = true
    await renderDetail(VIEWER)

    const button = screen.getByRole('button', { name: 'Kopie erstellen' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Kopie erstellen ist offline nicht möglich.',
    )
    fireEvent.click(button)
    expect(screen.queryByText(/^editor/)).toBeNull()
  })

  it('disables the phone menu entry offline', async () => {
    network.offline = true
    await renderDetail(OWNER, 390)

    const item = await menuItem()
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(item.getAttribute('aria-describedby') ?? '')).toBeTruthy()
    fireEvent.click(item)
    expect(screen.queryByText(/^editor/)).toBeNull()
  })
})
