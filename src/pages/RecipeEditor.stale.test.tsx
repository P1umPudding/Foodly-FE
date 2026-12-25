// The editor against the mock backend (#558): saves carry the updatedAt they build on, so the editor's own saves pass
// and a change made elsewhere meanwhile turns the next save into a conflict entry instead of overwriting it.
import 'fake-indexeddb/auto'
import { act, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreateRecipe, Recipe } from '../api/protocol'
import { typeText, fieldText } from '../test/tagField'

vi.hoisted(() => vi.stubEnv('VITE_MOCK', '1'))

const params = vi.hoisted(() => ({ id: '' }))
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
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useCurrentUserId: () => 1,
}))

const { bootstrap, foodly } = await import('../api')
const { mockData, mockRequest } = await import('../mocks')
const { clearOfflineStore } = await import('../api/offline/db')
const { RecipeEditor } = await import('./RecipeEditor')

const input: CreateRecipe = {
  name: 'Pasta',
  tags: [],
  source: null,
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: 4,
  sizeText: '{Portionen}',
  sizeNote: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [{ name: null, ingredients: [], steps: ['Kochen.'] }],
}

const title = () => screen.getByLabelText('Titel') as HTMLInputElement
const pastDebounce = () => act(() => vi.advanceTimersByTimeAsync(800))
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)
let id: number

beforeAll(async () => {
  await bootstrap()
})
// vmThreads share process.env within a worker: the stub must not reach the next file.
afterAll(() => {
  vi.unstubAllEnvs()
})

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  id = ((await mockRequest('recipes.create', { input })) as Recipe).id
  params.id = String(id)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('RecipeEditor · changed elsewhere (#558)', () => {
  it('saves twice in a row without a conflict, then reports a change made elsewhere and shows the server state', async () => {
    const update = vi.spyOn(foodly, 'updateRecipe')
    render(
      <TooltipProvider>
        <RecipeEditor />
      </TooltipProvider>,
    )
    await waitFor(() => expect(fieldText(title())).toBe('Pasta'))

    for (const name of ['Pasta eins', 'Pasta zwei']) {
      later(1000)
      typeText(title(), name)
      await pastDebounce()
      await waitFor(() => expect(mockData.recipes.find((r) => r.id === id)?.name).toBe(name))
    }
    expect(update).toHaveBeenCalledTimes(2)
    await expect(update.mock.results[1].value).resolves.toMatchObject({ name: 'Pasta zwei' })
    expect(foodly.offline.conflicts()).toEqual([])

    // Another device saves meanwhile.
    later(1000)
    await mockRequest('recipes.update', { id, input: { ...input, name: 'Pasta von woanders' } })

    later(1000)
    typeText(title(), 'Pasta drei')
    await pastDebounce()
    await waitFor(() =>
      expect(foodly.offline.conflicts()).toEqual([
        expect.objectContaining({
          recipeId: id,
          name: 'Pasta drei',
          message: 'Das Rezept wurde inzwischen an anderer Stelle geändert.',
        }),
      ]),
    )
    await waitFor(() => expect(fieldText(title())).toBe('Pasta von woanders'))
    expect(screen.getByText('Das Rezept wurde inzwischen an anderer Stelle geändert')).toBeTruthy()
    expect(mockData.recipes.find((r) => r.id === id)?.name).toBe('Pasta von woanders')
  })
})
