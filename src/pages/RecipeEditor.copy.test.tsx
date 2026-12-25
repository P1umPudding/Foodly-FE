// „Kopie erstellen“ (#542): the editor opens a draft of the source on /recipes/new?copyOf=<id>; nothing is created
// before Anlegen, which goes through foodly.copyRecipe and carries the source's categories over.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider, toast } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeEditor } from './RecipeEditor'
import { foodly } from '../api'
import { ApiError } from '../api/http'
import { setViewport } from '../test/viewport'
import type { Recipe, UserCategory } from '../api/protocol'
import { typeText, fieldText } from '../test/tagField'

const navigate = vi.fn()

vi.mock('react-router', () => ({
  useParams: () => ({}),
  useNavigate: () => navigate,
  useLocation: () => ({ key: 'default', pathname: '/recipes/new', search: '?copyOf=5', hash: '', state: null }),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}))

const refreshCategories = vi.hoisted(() => vi.fn())
vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
  useCategoryWriter: () => ({ patch: () => true, refresh: () => {}, reorder: async () => {} }),
  useRefreshCategories: () => refreshCategories,
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useTag: () => undefined,
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useIngredient: () => undefined,
  // A viewer of the source: copying needs no edit rights.
  useCurrentUserId: () => 1,
}))

const NUTRITION = { kcal: 400, fat: 10, carbs: 50, protein: 20 }

function source(over: Partial<Recipe> = {}): Recipe {
  return {
    id: 5,
    owner: 2,
    editors: [],
    viewers: [1],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'Linsensuppe',
    tags: [],
    source: 'https://example.org/linsen',
    rating: [],
    time: null,
    workMinutes: 15,
    overallMinutes: 40,
    sizeNumber: 4,
    sizeText: 'Portionen',
    sizeNote: '1 Topf',
    notes: ['Schmeckt am nächsten Tag besser.'],
    mainImage: { id: 31, hash: 'h31', name: null },
    images: [{ id: 32, hash: 'h32', name: null }],
    sections: [
      {
        id: 1,
        name: null,
        steps: ['Linsen kochen.'],
        ingredients: [
          {
            id: 11,
            ingredient: null,
            text: 'rote Linsen',
            amount: '200',
            amountPrefix: null,
            displayName: null,
            unit: 'g',
          },
        ],
      },
    ],
    nutrition: NUTRITION,
    ...over,
  }
}

function category(id: number, recipes: number[]): UserCategory {
  return { id, user: 1, name: `K${id}`, recipes, order: null, color: '#16a34a', colorLight: null, colorDark: null }
}

const view = () =>
  render(
    <TooltipProvider>
      <RecipeEditor />
    </TooltipProvider>,
  )
const title = () => screen.getByLabelText('Titel') as HTMLInputElement
const anlegen = () => fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
const unloadBlocked = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

let writes: {
  copy: ReturnType<typeof vi.spyOn>
  create: ReturnType<typeof vi.spyOn>
  update: ReturnType<typeof vi.spyOn>
}

beforeEach(() => {
  setViewport(1200)
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(source())
  writes = {
    copy: vi.spyOn(foodly, 'copyRecipe').mockResolvedValue(source({ id: 99, owner: 1, viewers: [] })),
    create: vi.spyOn(foodly, 'createRecipe'),
    update: vi.spyOn(foodly, 'updateRecipe'),
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  navigate.mockReset()
  refreshCategories.mockReset()
})

describe('RecipeEditor · Kopie erstellen', () => {
  it('opens with everything of the source, the name unchanged, and creates nothing before Anlegen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    view()

    await waitFor(() => expect(fieldText(title())).toBe('Linsensuppe'))
    expect(foodly.getRecipe).toHaveBeenCalledWith(5)
    expect(screen.getByDisplayValue('rote Linsen')).toBeTruthy()
    expect(fieldText(screen.getByRole('textbox', { name: 'Schritt 1' }))).toBe('Linsen kochen.')
    expect(fieldText(screen.getByRole('textbox', { name: 'Notiz 1' }))).toBe('Schmeckt am nächsten Tag besser.')
    expect(screen.getByDisplayValue('https://example.org/linsen')).toBeTruthy()
    expect(screen.queryByTestId('new-recipe-options')).toBeNull()

    // Well past the autosave debounce: still nothing on the server.
    typeText(title(), 'Linsensuppe scharf')
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(writes.copy).not.toHaveBeenCalled()
    expect(writes.create).not.toHaveBeenCalled()
    expect(writes.update).not.toHaveBeenCalled()
  })

  it('creates the copy at Anlegen with the source images, nutrition and categories, then opens it', async () => {
    vi.spyOn(foodly, 'listCategories').mockResolvedValue([category(7, [3, 5]), category(8, [3])])
    const setRecipes = vi.spyOn(foodly, 'setCategoryRecipes').mockResolvedValue(category(7, [3, 5, 99]))
    view()
    await waitFor(() => expect(fieldText(title())).toBe('Linsensuppe'))

    const upload = vi.spyOn(foodly, 'uploadImage')
    const deleteImage = vi.spyOn(foodly, 'deleteImage').mockResolvedValue()
    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/99', { replace: true }))
    expect(upload).not.toHaveBeenCalled()
    expect(deleteImage).not.toHaveBeenCalled()
    expect(writes.copy).toHaveBeenCalledWith(
      5,
      expect.objectContaining({
        name: 'Linsensuppe',
        mainImage: 31,
        images: [32],
        sizeNumber: 4,
        sizeNote: '1 Topf',
        nutrition: NUTRITION,
        notes: ['Schmeckt am nächsten Tag besser.'],
      }),
    )
    expect(writes.create).not.toHaveBeenCalled()
    expect(setRecipes).toHaveBeenCalledTimes(1)
    expect(setRecipes).toHaveBeenCalledWith(7, [3, 5, 99])
  })

  it('drops the nutrition when the size turns into free text, since it would change meaning', async () => {
    vi.spyOn(foodly, 'listCategories').mockResolvedValue([])
    view()
    await waitFor(() => expect(fieldText(title())).toBe('Linsensuppe'))

    fireEvent.click(screen.getByRole('radio', { name: 'Freitext' }))
    anlegen()

    await waitFor(() => expect(writes.copy).toHaveBeenCalled())
    expect(writes.copy.mock.calls[0][1]).not.toHaveProperty('nutrition')
  })

  it('still opens the copy when its categories could not be set', async () => {
    vi.spyOn(foodly, 'listCategories').mockRejectedValue(new Error('down'))
    const error = vi.spyOn(toast, 'error')
    view()
    await waitFor(() => expect(fieldText(title())).toBe('Linsensuppe'))

    anlegen()

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/99', { replace: true }))
    expect(error).toHaveBeenCalledWith('Kopie angelegt, Kategorien konnten nicht übernommen werden.')
  })

  it('keeps the draft and says so when the copy fails', async () => {
    writes.copy.mockRejectedValue(new Error('Offline nicht möglich'))
    const error = vi.spyOn(toast, 'error')
    view()
    await waitFor(() => expect(fieldText(title())).toBe('Linsensuppe'))

    anlegen()

    await waitFor(() => expect(error).toHaveBeenCalledWith('Kopie konnte nicht angelegt werden: Offline nicht möglich'))
    expect(navigate).not.toHaveBeenCalled()
    expect(fieldText(title())).toBe('Linsensuppe')
  })

  it('asks before leaving only once the copy was changed, and leaving creates nothing', async () => {
    const deleteImage = vi.spyOn(foodly, 'deleteImage').mockResolvedValue()
    const { unmount } = view()
    await waitFor(() => expect(fieldText(title())).toBe('Linsensuppe'))
    expect(unloadBlocked()).toBe(false)

    typeText(title(), 'Linsensuppe scharf')
    expect(unloadBlocked()).toBe(true)

    unmount()
    await act(() => Promise.resolve())
    expect(writes.copy).not.toHaveBeenCalled()
    expect(writes.create).not.toHaveBeenCalled()
    expect(writes.update).not.toHaveBeenCalled()
    // The source's images are only referenced, never this editor's to delete.
    expect(deleteImage).not.toHaveBeenCalled()
  })

  it('shows the load error card when the source cannot be read', async () => {
    vi.mocked(foodly.getRecipe).mockRejectedValue(new ApiError('Not Found', 404, 'NOT_FOUND', true))
    view()

    await screen.findByRole('link', { name: 'Zur Liste' })
    expect(screen.queryByLabelText('Titel')).toBeNull()
  })
})
