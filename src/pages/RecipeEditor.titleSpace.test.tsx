// #687: a space typed behind a tag chip at the end of the title must survive the autosave round trip. The save sends
// the title trimmed (toCreateRecipe), and the server's answer is the trimmed recipe: neither may write the trimmed name
// back over what the field shows.
import { act, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeEditor } from './RecipeEditor'
import { foodly } from '../api'
import type { Recipe } from '../api/protocol'
import { fieldText, typeText } from '../test/tagField'

let params: { id?: string } = {}
vi.mock('react-router', () => ({
  useParams: () => params,
  useNavigate: () => vi.fn(),
  useLocation: () => ({ key: 'default', state: null }),
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => <a href={to}>{children}</a>,
}))
vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
  useCategoryWriter: () => ({ patch: () => true, refresh: () => {}, reorder: async () => {} }),
  useRefreshCategories: () => () => {},
  useTags: () => ({
    byId: { Vegan: { id: 'Vegan', svg: null } },
    list: [{ id: 'Vegan', svg: null }],
    status: 'ready',
    hasLocal: () => false,
    refresh: () => {},
  }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useCurrentUserId: () => 1,
}))

const recipe = (name: string): Recipe => ({
  id: 5,
  owner: 1,
  editors: [],
  viewers: [],
  createdAt: null,
  updatedAt: null,
  myAccessSince: null,
  rating: [],
  name,
  tags: [],
  source: null,
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: 4,
  sizeText: '{Portionen}',
  notes: [],
  mainImage: null,
  images: [],
  sections: [{ id: 1, name: null, ingredients: [], steps: ['Kochen.'] }],
})

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  params = { id: '5' }
  vi.spyOn(foodly.offline, 'onQueueEvent').mockImplementation(() => () => {})
  vi.spyOn(foodly.offline, 'resolveId').mockImplementation((id) => id)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('RecipeEditor · title with a trailing space (#687)', () => {
  it('keeps the space behind a chip while autosave sends the trimmed title and gets it back', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe('Pasta'))
    const update = vi.spyOn(foodly, 'updateRecipe').mockImplementation(async (_id, input) => recipe(input.name))
    render(
      <TooltipProvider>
        <RecipeEditor />
      </TooltipProvider>,
    )
    const title = () => screen.getByLabelText('Titel')
    await waitFor(() => expect(fieldText(title())).toBe('Pasta'))

    typeText(title(), 'Pasta {Vegan} ')
    await act(() => vi.advanceTimersByTimeAsync(800))
    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(update.mock.calls[update.mock.calls.length - 1][1].name).toBe('Pasta {Vegan}')
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(fieldText(title())).toBe('Pasta {Vegan} ')

    typeText(title(), 'Pasta {Vegan} mit')
    expect(fieldText(title())).toBe('Pasta {Vegan} mit')
  })
})
