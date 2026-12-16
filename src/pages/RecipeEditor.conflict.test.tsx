// The editor after the server refused an offline change of its recipe (#392). The conflict events are fed straight to
// the editor's listener; how they come about is queue.test.ts's business.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeEditor } from './RecipeEditor'
import { foodly } from '../api'
import type { Conflict } from '../api/offline/conflicts'
import type { QueueEvent } from '../api/offline/queue'
import type { Recipe } from '../api/protocol'
import { typeText, fieldText } from '../test/tagField'

const navigate = vi.fn()
let params: { id?: string } = {}

vi.mock('react-router', () => ({
  useParams: () => params,
  useNavigate: () => navigate,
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

function recipe(id: number, name: string): Recipe {
  return {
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
  }
}

const conflict = (over: Partial<Conflict>): Conflict => ({
  id: 'c1',
  recipeId: 5,
  name: 'Pasta',
  action: 'Rezept bearbeiten',
  message: 'abgelehnt',
  text: '',
  at: 0,
  ...over,
})

let listeners: ((event: QueueEvent) => void)[] = []
const fire = (event: QueueEvent) => act(() => listeners.forEach((fn) => fn(event)))
const pastDebounce = () => act(() => vi.advanceTimersByTimeAsync(800))
const title = () => screen.getByLabelText('Titel') as HTMLInputElement
const NOTICE = 'Deine Offline-Änderung wurde abgelehnt'

const view = () =>
  render(
    <TooltipProvider>
      <RecipeEditor />
    </TooltipProvider>,
  )

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  listeners = []
  vi.spyOn(foodly.offline, 'onQueueEvent').mockImplementation((fn) => {
    listeners.push(fn)
    return () => (listeners = listeners.filter((l) => l !== fn))
  })
  vi.spyOn(foodly.offline, 'resolveId').mockImplementation((id) => id)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  navigate.mockReset()
  params = {}
})

describe('RecipeEditor · conflict', () => {
  it('drops the refused draft, shows the notice and the server state, and saves only new edits', async () => {
    params = { id: '5' }
    const get = vi
      .spyOn(foodly, 'getRecipe')
      .mockResolvedValueOnce(recipe(5, 'Pasta'))
      .mockResolvedValueOnce(recipe(5, 'Pasta vom Server'))
    const update = vi.spyOn(foodly, 'updateRecipe').mockImplementation(async (id, input) => recipe(id, input.name))
    view()
    await waitFor(() => expect(fieldText(title())).toBe('Pasta'))

    // An edit whose debounce is still running when the conflict arrives. Here autosave switching off already stops it;
    // the guard against saving the refused draft on unmount is the next test's.
    typeText(title(), 'Pasta abgelehnt')
    fire({ type: 'conflict', conflict: conflict({}), kind: 'update' })
    await pastDebounce()

    expect(screen.getByText(NOTICE)).toBeTruthy()
    await waitFor(() => expect(fieldText(title())).toBe('Pasta vom Server'))
    expect(get).toHaveBeenCalledTimes(2)
    await pastDebounce()
    expect(update).not.toHaveBeenCalled()

    // Autosave is back for real edits, and the notice goes with the first one.
    typeText(title(), 'Pasta neu')
    expect(screen.queryByText(NOTICE)).toBeNull()
    await pastDebounce()
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update).toHaveBeenCalledWith(5, expect.objectContaining({ name: 'Pasta neu' }), expect.anything())
  })

  it('leaves for the list when its create was refused, without saving the draft on the way out', async () => {
    params = { id: '-3' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(-3, 'Offline neu'))
    const update = vi.spyOn(foodly, 'updateRecipe').mockImplementation(async (id, input) => recipe(id, input.name))
    const { unmount } = view()
    await waitFor(() => expect(fieldText(title())).toBe('Offline neu'))

    typeText(title(), 'Offline neu 2')
    fire({
      type: 'conflict',
      conflict: conflict({ recipeId: null, tempId: -3, action: 'Neues Rezept anlegen', status: 422 }),
      kind: 'create',
    })
    expect(navigate).toHaveBeenCalledWith('/recipes', { replace: true })
    // The route change unmounts the editor; its flush must not send the refused draft.
    unmount()
    await pastDebounce()
    expect(update).not.toHaveBeenCalled()
  })

  it('leaves for the list when the recipe is gone (404), for the recipe when edit rights are gone (403)', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(5, 'Pasta'))
    const first = view()
    await waitFor(() => expect(fieldText(title())).toBe('Pasta'))
    fire({ type: 'conflict', conflict: conflict({ status: 404 }), kind: 'update' })
    expect(navigate).toHaveBeenCalledWith('/recipes', { replace: true })
    first.unmount()

    navigate.mockReset()
    view()
    await waitFor(() => expect(fieldText(title())).toBe('Pasta'))
    fire({ type: 'conflict', conflict: conflict({ status: 403 }), kind: 'update' })
    expect(navigate).toHaveBeenCalledWith('/recipes/5', { replace: true })
  })

  it('ignores conflicts of other recipes and other kinds', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(5, 'Pasta'))
    view()
    await waitFor(() => expect(fieldText(title())).toBe('Pasta'))

    fire({ type: 'conflict', conflict: conflict({ recipeId: 6 }), kind: 'update' })
    fire({ type: 'conflict', conflict: conflict({ status: 404 }), kind: 'rating' })
    fire({ type: 'conflict', conflict: conflict({ recipeId: null, tempId: -9 }), kind: 'create' })
    expect(navigate).not.toHaveBeenCalled()
    expect(screen.queryByText(NOTICE)).toBeNull()
  })

  it('still on the temp id after its create was uploaded, it recognises a conflict under the real id', async () => {
    params = { id: '-3' }
    vi.spyOn(foodly.offline, 'resolveId').mockImplementation((id) => (id === -3 ? 7 : id))
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(7, 'Offline neu'))
    view()
    await waitFor(() => expect(fieldText(title())).toBe('Offline neu'))

    fire({ type: 'conflict', conflict: conflict({ recipeId: 7 }), kind: 'update' })
    expect(screen.getByText(NOTICE)).toBeTruthy()
  })

  it('keeps the notice over the error card when the reload fails, and saves again after a retry', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe')
      .mockResolvedValueOnce(recipe(5, 'Pasta'))
      .mockRejectedValueOnce(new Error('Offline nicht verfügbar'))
      .mockResolvedValueOnce(recipe(5, 'Pasta vom Server'))
    const update = vi.spyOn(foodly, 'updateRecipe').mockImplementation(async (id, input) => recipe(id, input.name))
    view()
    await waitFor(() => expect(fieldText(title())).toBe('Pasta'))

    fire({ type: 'conflict', conflict: conflict({}), kind: 'update' })
    await waitFor(() => expect(screen.getByText('Rezept konnte nicht geladen werden')).toBeTruthy())
    expect(screen.getByText(NOTICE)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /erneut versuchen/i }))
    await waitFor(() => expect(fieldText(title())).toBe('Pasta vom Server'))
    typeText(title(), 'Pasta neu')
    await pastDebounce()
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(5, expect.objectContaining({ name: 'Pasta neu' }), expect.anything()),
    )
  })
  describe('a save under way (#427)', () => {
    it('drops a save still running and shows no „Gespeichert“ for the discarded draft', async () => {
      params = { id: '5' }
      vi.spyOn(foodly, 'getRecipe')
        .mockResolvedValueOnce(recipe(5, 'Pasta'))
        .mockResolvedValueOnce(recipe(5, 'Pasta vom Server'))
      let finish!: () => void
      let sent: AbortSignal | undefined
      vi.spyOn(foodly, 'updateRecipe').mockImplementation((id, input, options) => {
        sent = options?.signal
        return new Promise((resolve) => (finish = () => resolve(recipe(id, input.name))))
      })
      view()
      await waitFor(() => expect(fieldText(title())).toBe('Pasta'))

      typeText(title(), 'Pasta abgelehnt')
      await pastDebounce()
      await waitFor(() => expect(screen.getByText('Speichert …')).toBeTruthy())
      expect(sent?.aborted).toBe(false)

      fire({ type: 'conflict', conflict: conflict({}), kind: 'update' })
      // The API drops the save at its next step (queue.test.ts); here it ends anyway, as a PUT already sent would.
      expect(sent?.aborted).toBe(true)
      await act(async () => finish())
      await waitFor(() => expect(fieldText(title())).toBe('Pasta vom Server'))

      expect(screen.getByText(NOTICE)).toBeTruthy()
      expect(screen.queryByText('Gespeichert')).toBeNull()
      expect(screen.queryByText('Speichert …')).toBeNull()
    })

    it('does not keep showing „Gespeichert“ from a save before the conflict', async () => {
      params = { id: '5' }
      vi.spyOn(foodly, 'getRecipe')
        .mockResolvedValueOnce(recipe(5, 'Pasta'))
        .mockResolvedValueOnce(recipe(5, 'Pasta vom Server'))
      vi.spyOn(foodly, 'updateRecipe').mockImplementation(async (id, input) => recipe(id, input.name))
      view()
      await waitFor(() => expect(fieldText(title())).toBe('Pasta'))

      typeText(title(), 'Pasta offline')
      await pastDebounce()
      await waitFor(() => expect(screen.getByText('Gespeichert')).toBeTruthy())

      fire({ type: 'conflict', conflict: conflict({}), kind: 'update' })
      await waitFor(() => expect(fieldText(title())).toBe('Pasta vom Server'))

      expect(screen.getByText(NOTICE)).toBeTruthy()
      expect(screen.queryByText('Gespeichert')).toBeNull()
    })
  })
})
