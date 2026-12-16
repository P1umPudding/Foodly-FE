// The editor against the real offline store (#427): a conflict that arrives while a save is still on its way to the
// queue keeps that save out of it. The conflict itself is fed to the editor's listener; that the queue emits it
// before a waiting write's queue step is queue.test.ts's business.
import 'fake-indexeddb/auto'
import { act, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, seedSession } from '../test/auth'
import { clearOfflineStore, offlineGet } from '../api/offline/db'
import type { QueueEvent, QueuedOp } from '../api/offline/queue'
import { typeText, fieldText } from '../test/tagField'

vi.mock('react-router', () => ({
  useParams: () => ({ id: '5' }),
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

vi.mock('../api/offline/cache', { spy: true })

const recipe = (id: number, name: string) => ({
  id,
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

let online = true

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  seedSession({ userId: 1 })
  localStorage.setItem(
    'foodly.offline.settings',
    JSON.stringify({ enabled: true, upload: 'mobile', download: 'mobile' }),
  )
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const match = String(input).match(/\/recipes\/(\d+)$/)
    if (match) return jsonResponse(200, recipe(Number(match[1]), 'Pasta'))
    throw new Error(`unexpected fetch ${String(input)}`)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('RecipeEditor · conflict while a save is on its way (offline)', () => {
  it('adds nothing of the discarded draft to the queue', async () => {
    vi.stubEnv('VITE_MOCK', '')
    vi.resetModules()
    const { foodly } = await import('../api')
    const cache = await import('../api/offline/cache')
    const { RecipeEditor } = await import('./RecipeEditor')

    await foodly.getRecipe(5) // cached while online, as the editor opens it offline
    online = false

    let listeners: ((event: QueueEvent) => void)[] = []
    vi.spyOn(foodly.offline, 'onQueueEvent').mockImplementation((fn) => {
      listeners.push(fn)
      return () => (listeners = listeners.filter((l) => l !== fn))
    })
    render(
      <TooltipProvider>
        <RecipeEditor />
      </TooltipProvider>,
    )
    const title = () => screen.getByLabelText('Titel') as HTMLInputElement
    await waitFor(() => expect(fieldText(title())).toBe('Pasta'))

    // Holds the save on its way to the queue: queueRecipeWrite reads the cached copy before it enqueues.
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const actual = await vi.importActual<typeof cache>('../api/offline/cache')
    const readCached = vi.mocked(cache.readCachedRecipe)
    readCached.mockClear()
    readCached.mockImplementationOnce(async (...args) => {
      await held
      return actual.readCachedRecipe(...args)
    })

    typeText(title(), 'Pasta verworfen')
    await waitFor(() => expect(readCached).toHaveBeenCalledTimes(1), { timeout: 3000 })

    act(() =>
      listeners.forEach((fn) =>
        fn({
          type: 'conflict',
          kind: 'update',
          conflict: { id: 'c1', recipeId: 5, name: 'Pasta', action: 'Rezept bearbeiten', message: '', text: '', at: 0 },
        }),
      ),
    )
    release()

    await waitFor(() => expect(screen.getByText('Deine Offline-Änderung wurde abgelehnt')).toBeTruthy())
    await waitFor(() => expect(fieldText(title())).toBe('Pasta'))
    const queued = (await offlineGet<QueuedOp[]>('queue', '1')) ?? []
    expect(queued).toEqual([])
    expect(foodly.offline.queueState().pending).toBe(0)
  })
})
