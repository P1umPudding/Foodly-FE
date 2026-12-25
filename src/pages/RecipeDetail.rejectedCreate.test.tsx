// The detail page of an offline-created recipe whose create the server refused (#392). Its own file: the id here is a
// temp id, the other detail tests fix it to 5.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeDetail } from './RecipeDetail'
import { foodly } from '../api'
import type { Conflict } from '../api/offline/conflicts'

vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  useLocation: () => ({ key: 'default' }),
  useParams: () => ({ id: '-3' }),
  useNavigate: () => vi.fn(),
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => <a href={to}>{children}</a>,
}))

vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready' }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useRefreshCategories: () => () => {},
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCurrentUserId: () => 1,
  useUsers: () => [],
}))

const rejectedCreate: Conflict = {
  id: 'c1',
  recipeId: null,
  tempId: -3,
  name: 'Offline neu',
  action: 'Neues Rezept anlegen',
  message: 'Name zu lang',
  text: '',
  at: 0,
}

function renderDetail(conflicts: Conflict[]) {
  vi.spyOn(foodly, 'getRecipe').mockRejectedValue(new Error('Offline nicht verfügbar'))
  // One stable array: useSyncExternalStore compares snapshots by identity.
  vi.spyOn(foodly.offline, 'conflicts').mockReturnValue(conflicts)
  render(
    <TooltipProvider>
      <RecipeDetail />
    </TooltipProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('RecipeDetail · refused offline create', () => {
  it('says the recipe could not be created and leads back to the list', async () => {
    renderDetail([rejectedCreate])
    await waitFor(() => expect(screen.getByText('Dieses Rezept konnte nicht angelegt werden')).toBeTruthy())
    expect(screen.getByRole('link', { name: 'Zur Liste' }).getAttribute('href')).toBe('/recipes')
    expect(screen.queryByText('Rezept konnte nicht geladen werden')).toBeNull()
  })

  it('keeps the usual error card without such a conflict', async () => {
    renderDetail([{ ...rejectedCreate, tempId: -4 }])
    await waitFor(() => expect(screen.getByText('Rezept konnte nicht geladen werden')).toBeTruthy())
    expect(screen.queryByText('Dieses Rezept konnte nicht angelegt werden')).toBeNull()
  })
})
