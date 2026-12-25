import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider, toast } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeEditor } from './RecipeEditor'
import { ApiError, foodly } from '../api'
import { NetworkError } from '../api/http'
import type { Recipe, UserCategory } from '../api/protocol'
import { typeText, fieldText } from '../test/tagField'

const navigate = vi.fn()
let params: { id?: string } = {}
let locationState: unknown = null

vi.mock('react-router', () => ({
  useParams: () => params,
  useNavigate: () => navigate,
  useLocation: () => ({ key: 'default', state: locationState }),
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => <a href={to}>{children}</a>,
}))

const refreshCategories = vi.hoisted(() => vi.fn())
// The user's own categories (#637); empty unless a test sets them.
const myCategories = vi.hoisted(() => ({ list: [] as UserCategory[] }))
// A tag named „Neu“ counts as created on this device and not yet known to the server (#568).
const refreshTags = vi.hoisted(() => vi.fn())
vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: myCategories.list, status: 'ready', error: null, retry: () => {} }),
  useCategoryWriter: () => ({ patch: () => true, refresh: () => {}, reorder: async () => {} }),
  useRefreshCategories: () => refreshCategories,
  useTags: () => ({
    byId: {},
    list: [],
    status: 'ready',
    hasLocal: (ids: string[]) => ids.includes('Neu'),
    add: (id: string) => ({ id, svg: null }),
    forget: () => {},
    refresh: refreshTags,
  }),
  useIngredients: () => ({ byId: { 1: { id: 1, name: 'Zwiebel' } }, status: 'ready' }),
  useCurrentUserId: () => 1,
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
    rating: [],
    name: 'Pasta',
    tags: [],
    source: null,
    time: '20 min',
    workMinutes: 20,
    overallMinutes: 40,
    sizeNumber: 4,
    sizeText: '{Portionen}',
    notes: [],
    mainImage: null,
    images: [],
    sections: [{ id: 1, name: null, ingredients: [], steps: ['Kochen.'] }],
    ...over,
  }
}

const view = () =>
  render(
    <TooltipProvider>
      <RecipeEditor />
    </TooltipProvider>,
  )

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  navigate.mockReset()
  refreshCategories.mockClear()
  myCategories.list = []
  params = {}
  locationState = null
})

describe('RecipeEditor · new', () => {
  it('starts from a handed-over draft and creates it from there', async () => {
    const { draftFromFields } = await import('../editor/recognized')
    locationState = {
      imported: JSON.parse(
        JSON.stringify({
          draft: draftFromFields({ name: 'Linsensuppe', ingredients: '1 Zwiebel', steps: 'Kochen' }, [
            { id: 1, name: 'Zwiebel' },
          ]),
          info: { kind: 'photo' },
        }),
      ),
    }
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue(recipe({ id: 9, name: 'Linsensuppe' }))
    view()
    expect(fieldText(screen.getByLabelText('Titel'))).toBe('Linsensuppe')
    expect(screen.queryByRole('link', { name: 'Foto' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls[0][0]).toMatchObject({
      name: 'Linsensuppe',
      sections: [{ ingredients: [expect.objectContaining({ ingredient: 1, amount: '1' })], steps: ['Kochen'] }],
    })
  })

  it('creates the recipe and goes to the detail page', async () => {
    params = {}
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue(recipe({ id: 42 }))
    view()

    typeText(screen.getByLabelText('Titel'), 'Neues Rezept')
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))

    await waitFor(() =>
      expect(foodly.createRecipe).toHaveBeenCalledWith(expect.objectContaining({ name: 'Neues Rezept' })),
    )
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/42', { replace: true }))
    // No category picked: no category request, and no catalog reload (#637).
    expect(refreshCategories).not.toHaveBeenCalled()
  })

  it('goes to the local copy of a recipe created offline', async () => {
    params = {}
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue(recipe({ id: -1 }))
    view()

    typeText(screen.getByLabelText('Titel'), 'Offline')
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/-1', { replace: true }))
  })

  it('will not create a nameless recipe', () => {
    params = {}
    const create = vi.spyOn(foodly, 'createRecipe')
    view()

    const anlegen = screen.getByRole('button', { name: 'Anlegen' })
    expect(anlegen.getAttribute('aria-disabled')).toBe('true')
    // aria-disabled keeps it focusable, so a keyboard activation still arrives as a click.
    fireEvent.click(anlegen)
    expect(create).not.toHaveBeenCalled()
  })
})

describe('RecipeEditor · edit', () => {
  it('autosaves a change and carries `time` through untouched', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    view()

    await waitFor(() => expect(fieldText(screen.getByLabelText('Titel'))).toBe('Pasta'))

    typeText(screen.getByLabelText('Titel'), 'Pasta bianca')

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect(update).toHaveBeenCalledWith(
      5,
      expect.objectContaining({ name: 'Pasta bianca', time: '20 min' }),
      expect.anything(),
    )
  })

  it('a recipe shared for editing: only the own categories, written on their own, never in the recipe PUT (#637)', async () => {
    params = { id: '5' }
    myCategories.list = [
      { id: 7, user: 1, name: 'Suppen', recipes: [], order: null, color: '#16a34a', colorLight: null, colorDark: null },
    ]
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe({ owner: 2, editors: [1] }))
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe({ owner: 2, editors: [1] }))
    const assign = vi.spyOn(foodly, 'setCategoryRecipes').mockResolvedValue({ ...myCategories.list[0], recipes: [5] })
    view()
    await waitFor(() => expect(fieldText(screen.getByLabelText('Titel'))).toBe('Pasta'))

    fireEvent.click(screen.getByRole('button', { name: 'Kategorie' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Suppen' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(7, [5]))
    expect(update).not.toHaveBeenCalled()

    typeText(screen.getByLabelText('Titel'), 'Pasta bianca')
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect(update.mock.calls[0][1]).not.toHaveProperty('categories')
  })

  it('reloads the tag catalog after a save only when the recipe carries a tag created here (#568)', async () => {
    params = { id: '5' }
    refreshTags.mockClear()
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    view()
    await waitFor(() => expect(fieldText(screen.getByLabelText('Titel'))).toBe('Pasta'))

    typeText(screen.getByLabelText('Titel'), 'Pasta bianca')
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect(refreshTags).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Tags'), { target: { value: 'Neu,' } })
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2), { timeout: 3000 })
    expect(update).toHaveBeenLastCalledWith(5, expect.objectContaining({ tags: ['Neu'] }), expect.anything())
    await waitFor(() => expect(refreshTags).toHaveBeenCalledTimes(1))
  })

  it('keeps the uploaded ref in the draft and saves only its id', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    vi.spyOn(foodly, 'uploadImage').mockResolvedValue({ id: 77, hash: 'h77', name: null })
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    view()

    await waitFor(() => expect(fieldText(screen.getByLabelText('Titel'))).toBe('Pasta'))
    const file = new File([new Uint8Array([1])], 'a.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('Fotos hinzufügen'), { target: { files: [file] } })

    await waitFor(() => expect(screen.getByRole('button', { name: 'Titelbild' })).toBeTruthy())
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect(update).toHaveBeenCalledWith(5, expect.objectContaining({ mainImage: 77, images: [] }), expect.anything())
  })

  it('shows a retry when the save fails', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    vi.spyOn(foodly, 'updateRecipe').mockRejectedValue(new Error('offline'))
    view()

    await waitFor(() => expect(fieldText(screen.getByLabelText('Titel'))).toBe('Pasta'))
    typeText(screen.getByLabelText('Titel'), 'X')

    await waitFor(() => screen.getByText('Nicht gespeichert'), { timeout: 3000 })
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy()
  })

  it('refuses to edit a recipe the user may only view', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe({ owner: 2, viewers: [1] }))
    view()

    await waitFor(() => screen.getByText('Kein Zugriff'))
    expect(screen.queryByLabelText('Titel')).toBeNull()
    // No tab bar on the phone editor: the page itself keeps clear of the bottom edge (#218).
    expect(screen.getByText('Kein Zugriff').closest('.max-w-3xl')!.className.split(/\s+/)).toContain(
      'phone:pb-[calc(2.5rem+env(safe-area-inset-bottom))]',
    )
  })

  it('surfaces a load failure as the neutral error card, without the raw message', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockRejectedValue(new Error('recipe 5 not found'))
    view()

    await waitFor(() => screen.getByText('Rezept konnte nicht geladen werden'))
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy()
    expect(screen.getByText('Zur Liste')).toBeTruthy()
    expect(screen.queryByText(/not found/)).toBeNull()
    expect(screen.getByText('Rezept konnte nicht geladen werden').closest('.pb-10')!.className.split(/\s+/)).toContain(
      'phone:pb-[calc(2.5rem+env(safe-area-inset-bottom))]',
    )
  })

  it('shows "Kein Zugriff" on a 403, with the list and no retry', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockRejectedValue(new ApiError('Forbidden', 403))
    view()

    // The text tells it apart from the viewer notice, which is also titled "Kein Zugriff".
    await waitFor(() => screen.getByText('Dieses Rezept wurde nicht mit dir geteilt.'))
    expect(screen.getByText('Kein Zugriff')).toBeTruthy()
    expect(screen.getByText('Zur Liste').closest('a')?.getAttribute('href')).toBe('/recipes')
    expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
    expect(screen.queryByText('Rezept konnte nicht geladen werden')).toBeNull()
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Rezept bearbeiten'])
  })

  it.each([new ApiError('Not Found', 404), new NetworkError(new TypeError('Failed to fetch'))])(
    'keeps the neutral card with retry for %s',
    async (error) => {
      params = { id: '5' }
      vi.spyOn(foodly, 'getRecipe').mockRejectedValue(error)
      view()

      await waitFor(() => screen.getByText('Rezept konnte nicht geladen werden'))
      expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy()
      expect(screen.queryByText('Kein Zugriff')).toBeNull()
    },
  )

  it('retries a failed load and then shows the editor', async () => {
    params = { id: '5' }
    const get = vi.spyOn(foodly, 'getRecipe').mockRejectedValueOnce(new Error('weg')).mockResolvedValue(recipe())
    view()

    fireEvent.click(await screen.findByRole('button', { name: 'Erneut versuchen' }))
    expect(screen.getByTestId('editor-skeleton')).toBeTruthy()
    await waitFor(() => expect(fieldText(screen.getByLabelText('Titel'))).toBe('Pasta'))
    expect(get).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Kein Zugriff')).toBeNull()
  })

  it('orders the phone flow images first, notes and source last, with safe-area room below (#218)', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    view()

    await waitFor(() => screen.getByLabelText('Titel'))
    // jsdom can't lay out `order`, so the classes stand in for the phone order; DOM order stays main → side.
    const block = (name: string) => screen.getByRole('heading', { name }).closest('section')!.className.split(/\s+/)
    expect(block('Bilder')).toContain('phone:order-first')
    expect(block('Notizen')).toContain('phone:order-last')
    expect(screen.getByLabelText('Quelle').closest('section')!.className.split(/\s+/)).toContain('phone:order-last')
    // Section → side column (`phone:contents`) → the two-column container, which stretches the phone flow (#407).
    const columns = screen.getByRole('heading', { name: 'Bilder' }).closest('section')!.parentElement!.parentElement!
    expect(columns.className.split(/\s+/)).toContain('phone:items-stretch')
    expect(screen.getByRole('heading', { level: 1 }).parentElement!.className.split(/\s+/)).toContain(
      'phone:pb-[calc(2.5rem+env(safe-area-inset-bottom))]',
    )
  })

  it('keeps the phone order and safe-area room in the loading skeleton (#218)', () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockReturnValue(new Promise(() => {}))
    view()

    const skeleton = screen.getByTestId('editor-skeleton')
    expect(skeleton.lastElementChild!.className.split(/\s+/)).toContain('phone:order-first')
    expect(skeleton.className.split(/\s+/)).toContain('phone:items-stretch')
    expect(skeleton.parentElement!.className.split(/\s+/)).toContain(
      'phone:pb-[calc(2.5rem+env(safe-area-inset-bottom))]',
    )
  })

  it('shows a loaded Zusatz and saves an edit to it', async () => {
    params = { id: '5' }
    const loaded = recipe({
      sections: [
        {
          id: 1,
          name: null,
          ingredients: [
            {
              id: 7,
              ingredient: { id: 1, name: 'Zwiebel' },
              text: 'gehackt',
              amount: '1',
              amountPrefix: null,
              displayName: null,
              unit: null,
            },
          ],
          steps: ['Kochen.'],
        },
      ],
    })
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(loaded)
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(loaded)
    view()

    await waitFor(() => expect(fieldText(screen.getByLabelText('Zusatz'))).toBe('gehackt'))

    typeText(screen.getByLabelText('Zusatz'), 'nach Geschmack')

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect(update.mock.calls[0][1].sections[0].ingredients[0]).toMatchObject({ ingredient: 1, text: 'nach Geschmack' })
  })

  it('adds a section', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    view()

    await waitFor(() => expect(fieldText(screen.getByLabelText('Titel'))).toBe('Pasta'))
    expect(screen.getAllByLabelText('Abschnittsname')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: /abschnitt hinzufügen/i }))

    expect(screen.getAllByLabelText('Abschnittsname')).toHaveLength(2)
    expect(screen.getByText(/Ein Abschnitt ohne Namen ist der Normalfall/)).toBeTruthy()
    // The timer hint sits in the first section only.
    expect(screen.getAllByText(/werden im Rezept zu Timern/)).toHaveLength(1)
  })

  it('moves a section down via its ⋯ menu and puts focus on "Abschnitt hinzufügen" after removing one', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    view()

    await waitFor(() => expect(fieldText(screen.getByLabelText('Titel'))).toBe('Pasta'))
    fireEvent.click(screen.getByRole('button', { name: /abschnitt hinzufügen/i }))
    typeText(screen.getAllByLabelText('Abschnittsname')[1], 'Teig')

    fireEvent.keyDown(screen.getByRole('button', { name: 'Abschnitt 1: Aktionen' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Nach unten' }))
    expect(fieldText(screen.getAllByLabelText('Abschnittsname')[0])).toBe('Teig')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    fireEvent.keyDown(screen.getByRole('button', { name: 'Abschnitt 2: Aktionen' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Entfernen' }))
    expect(screen.getAllByLabelText('Abschnittsname')).toHaveLength(1)
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /abschnitt hinzufügen/i })),
    )
  })
})

// Runs the 800 ms autosave debounce out (fake timers that still advance, so waitFor keeps working).
const pastDebounce = () => act(() => vi.advanceTimersByTimeAsync(800))
const count = () => screen.getByLabelText('Anzahl') as HTMLInputElement
const HINT = 'Nicht gespeichert – Portionen prüfen'

describe('RecipeEditor · portion count that is no size', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })

  it('loads, saves and shows a decimal count and its note; removing the note sends null (#635)', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe({ sizeNumber: 2.5, sizeNote: '1 Blech' }))
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    view()
    await waitFor(() => expect(count().value).toBe('2,5'))
    const note = () => screen.getByLabelText('Form / Bezugsgröße')
    expect(fieldText(note())).toBe('1 Blech')

    fireEvent.change(count(), { target: { value: '1,25' } })
    typeText(note(), '2 Bleche')
    await pastDebounce()
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update.mock.lastCall![1]).toMatchObject({ sizeNumber: 1.25, sizeNote: '2 Bleche' })

    typeText(note(), '')
    await pastDebounce()
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
    expect(update.mock.lastCall![1]).toMatchObject({ sizeNumber: 1.25, sizeNote: null })
  })

  it('a size in words saves without the note (#635)', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe({ sizeNote: '1 Blech' }))
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    view()
    await waitFor(() => expect(count().value).toBe('4'))
    fireEvent.click(screen.getByRole('radio', { name: 'Freitext' }))
    await pastDebounce()
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update.mock.lastCall![1]).toMatchObject({ sizeNumber: null, sizeNote: null })
  })

  it('saves nothing while the count is invalid, then saves the fix with every edit made meanwhile', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    view()
    await waitFor(() => expect(count().value).toBe('4'))

    fireEvent.change(count(), { target: { value: '0' } })
    typeText(screen.getByLabelText('Titel'), 'Pasta bianca')
    await pastDebounce()

    expect(update).not.toHaveBeenCalled()
    expect(screen.getByText(HINT)).toBeTruthy()
    const done = screen.getByRole('button', { name: 'Fertig' })
    expect(done.getAttribute('aria-disabled')).toBe('true')
    // finish() is async: let it run out before checking it did not navigate.
    await act(async () => {
      fireEvent.click(done)
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(navigate).not.toHaveBeenCalled()

    fireEvent.change(count(), { target: { value: '3' } })
    await pastDebounce()
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update).toHaveBeenCalledWith(
      5,
      expect.objectContaining({ name: 'Pasta bianca', sizeNumber: 3 }),
      expect.anything(),
    )
    expect(screen.queryByText(HINT)).toBeNull()
  })

  it('still saves a valid edit whose debounce runs into an invalid count', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    view()
    await waitFor(() => expect(count().value).toBe('4'))

    typeText(screen.getByLabelText('Titel'), 'Pasta bianca')
    fireEvent.change(count(), { target: { value: '0' } })
    await pastDebounce()

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update).toHaveBeenCalledWith(
      5,
      expect.objectContaining({ name: 'Pasta bianca', sizeNumber: 4 }),
      expect.anything(),
    )
    await pastDebounce()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('flags old data with 0 portions at once and saves only once it is fixed', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe({ sizeNumber: 0 }))
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    view()
    await waitFor(() => expect(count().value).toBe('0'))

    expect(screen.getByText('Bitte eine Zahl von 0,25 bis 999 eingeben.')).toBeTruthy()
    typeText(screen.getByLabelText('Titel'), 'Pasta bianca')
    await pastDebounce()
    expect(update).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Fertig' }).getAttribute('aria-disabled')).toBe('true')

    fireEvent.change(count(), { target: { value: '2' } })
    await pastDebounce()
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update).toHaveBeenCalledWith(
      5,
      expect.objectContaining({ name: 'Pasta bianca', sizeNumber: 2 }),
      expect.anything(),
    )
  })

  it('tells on leaving that edits held back by an invalid count were not saved', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe())
    const update = vi.spyOn(foodly, 'updateRecipe').mockResolvedValue(recipe())
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 0)
    const { unmount } = view()
    await waitFor(() => expect(count().value).toBe('4'))

    fireEvent.change(count(), { target: { value: '-2' } })
    unmount()

    expect(error).toHaveBeenCalledWith('Änderungen nicht gespeichert – Portionen prüfen.')
    await pastDebounce()
    expect(update).not.toHaveBeenCalled()
  })

  it('leaves untouched old data without a toast', async () => {
    params = { id: '5' }
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe({ sizeNumber: 0 }))
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 0)
    const { unmount } = view()
    await waitFor(() => expect(count().value).toBe('0'))

    unmount()

    expect(error).not.toHaveBeenCalled()
  })

  it('will not create a recipe with an invalid count, and discarding it is silent', () => {
    params = {}
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 0)
    const { unmount } = view()

    typeText(screen.getByLabelText('Titel'), 'Neues Rezept')
    fireEvent.change(count(), { target: { value: '0' } })

    const create = vi.spyOn(foodly, 'createRecipe')
    const anlegen = screen.getByRole('button', { name: 'Anlegen' })
    expect(anlegen.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(anlegen)
    expect(create).not.toHaveBeenCalled()
    unmount()
    expect(error).not.toHaveBeenCalled()
  })
})
