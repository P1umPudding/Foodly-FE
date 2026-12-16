import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import { mockData, mockRequest } from '../mocks'
import type { CreateRecipe, Recipe } from '../api/protocol'

// The category row has its own tests (RecipeDetail.categories); here it would only need more catalog mocks.
vi.mock('../components/category/RecipeCategoryChips', () => ({ RecipeCategoryChips: () => null }))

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

// On desktop without offline mode Löschen is the owner's only extra action, so it stands as its own button instead
// of an ⋯ with one entry (#520; with more entries it sits behind ⋯, see RecipeDetail.offline.test.tsx).
async function openDialog() {
  fireEvent.click(screen.getByRole('button', { name: 'Rezept löschen' }))
  return within(await screen.findByRole('alertdialog'))
}

afterEach(() => {
  vi.restoreAllMocks()
  navigate.mockReset()
  refreshCategories.mockClear()
})

describe('RecipeDetail delete', () => {
  it('shows the owner a „Rezept löschen“ button, not an ⋯ with one entry', async () => {
    await renderDetail(recipe({ owner: 1 }))
    expect(screen.queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull()
    await openDialog()
  })

  it('returns focus to the button when the dialog closes', async () => {
    await renderDetail(recipe())
    const dialog = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rezept löschen' })))
  })

  it.each([
    ['an editor', { owner: 2, editors: [1] }],
    ['a viewer', { owner: 2, viewers: [1] }],
  ])('hides the action from %s', async (_, over) => {
    await renderDetail(recipe(over))
    expect(screen.queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Rezept löschen' })).toBeNull()
  })

  it('cancelling does not delete', async () => {
    const del = vi.spyOn(foodly, 'deleteRecipe').mockResolvedValue()
    await renderDetail(recipe())

    const dialog = await openDialog()
    expect(dialog.getByText(/Linsensuppe/)).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(del).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('confirming deletes through the mock handler and goes to the list', async () => {
    const input: CreateRecipe = {
      name: 'Zum Löschen',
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
    const seeded = (await mockRequest('recipes.create', { input })) as Recipe
    vi.spyOn(foodly, 'deleteRecipe').mockImplementation((id) => mockRequest('recipes.delete', { id }) as Promise<void>)
    await renderDetail(seeded)

    const dialog = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Löschen' }))

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes', { replace: true }), { timeout: 2000 })
    expect(mockData.recipes.some((r) => r.id === seeded.id)).toBe(false)
    expect(refreshCategories).toHaveBeenCalledTimes(1)
  })

  it('disables both buttons while the delete runs', async () => {
    let resolve!: () => void
    vi.spyOn(foodly, 'deleteRecipe').mockReturnValue(new Promise<void>((r) => (resolve = r)))
    await renderDetail(recipe())

    const dialog = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Löschen' }))

    const confirm = dialog.getByRole('button', { name: 'Löschen' })
    await waitFor(() => expect(confirm.getAttribute('aria-disabled')).toBe('true'))
    expect(dialog.getByRole('button', { name: 'Abbrechen' }).hasAttribute('disabled')).toBe(true)

    fireEvent.click(confirm)
    expect(foodly.deleteRecipe).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeTruthy()

    resolve()
    await waitFor(() => expect(navigate).toHaveBeenCalled())
  })

  it('keeps the dialog open and shows the error when the delete fails', async () => {
    vi.spyOn(foodly, 'deleteRecipe').mockRejectedValue(new Error('Kaputt'))
    await renderDetail(recipe())

    const dialog = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Löschen' }))

    expect((await dialog.findByRole('alert')).textContent).toBe('Kaputt')
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(dialog.getByRole('button', { name: 'Löschen' }).getAttribute('aria-disabled')).toBe('false')
    expect(navigate).not.toHaveBeenCalled()
    expect(refreshCategories).not.toHaveBeenCalled()

    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    const reopened = await openDialog()
    expect(reopened.queryByRole('alert')).toBeNull()
  })
})
