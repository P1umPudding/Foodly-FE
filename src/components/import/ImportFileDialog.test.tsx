// „Rezepte importieren“ (#647): one recipe goes to the editor as a draft, several are picked and created here.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { toast } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import { ApiError } from '../../api/http'
import type { CreateRecipe, Recipe } from '../../api/protocol'
import { FOODLY_FORMAT, FOODLY_VERSION } from '../../export/foodlyFormat'
import { recipe as fixture } from '../../export/testRecipes'
import { setViewport } from '../../test/viewport'
import { ImportFileDialog } from './ImportFileDialog'

const refreshTags = vi.fn()
const addTag = vi.fn()
const retry = vi.fn()
let ingredientsStatus = 'ready'
vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({
    byId: { Vegan: { id: 'Vegan', svg: null } },
    status: 'ready',
    retry,
    add: addTag,
    refresh: refreshTags,
  }),
  useTag: () => undefined,
  useCurrentUserId: () => 1,
  useIngredients: () => ({ byId: {}, status: ingredientsStatus, retry }),
}))

const handlers = { onClose: vi.fn(), onImported: vi.fn(), onFinished: vi.fn() }
const recipes = (...names: string[]) =>
  new File([JSON.stringify(names.map((name) => ({ '@type': 'Recipe', name })))], 'rezepte.json')

const recipe = (over: Partial<Recipe>) => fixture({ mainImage: null, images: [], ...over })
const foodlyFile = (recipes: Recipe[]) =>
  new File(
    [JSON.stringify({ format: FOODLY_FORMAT, version: FOODLY_VERSION, exportedAt: '2026-12-24T10:00:00Z', recipes })],
    'foodly-export.json',
  )

let create: ReturnType<typeof vi.fn<(input: CreateRecipe) => Promise<Recipe>>>
const created = () => create.mock.calls.map(([input]) => input.name)

beforeEach(() => {
  setViewport(1200)
  create = vi.fn(() => Promise.resolve({ id: 1 } as Recipe))
  vi.spyOn(foodly, 'createRecipeOnline').mockImplementation(create)
  vi.spyOn(foodly, 'listRecipesForExport').mockResolvedValue([{ id: 9, name: 'brot' } as Recipe])
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  ingredientsStatus = 'ready'
})

const choose = (file: File) => fireEvent.change(screen.getByLabelText('Datei auswählen'), { target: { files: [file] } })
const button = (name: string) => screen.getByRole('button', { name })
async function review(...names: string[]) {
  render(<ImportFileDialog {...handlers} />)
  choose(recipes(...names))
  return within(await screen.findByRole('group', { name: 'Rezepte' }))
}

describe('ImportFileDialog', () => {
  it('hands a single recipe on as a draft and creates nothing', async () => {
    render(<ImportFileDialog {...handlers} />)
    choose(recipes('Brot'))
    await waitFor(() => expect(handlers.onClose).toHaveBeenCalled())
    expect(handlers.onImported).toHaveBeenCalledWith(
      expect.objectContaining({ draft: expect.objectContaining({ name: 'Brot' }) as object, photos: [] }),
    )
    expect(create).not.toHaveBeenCalled()
  })

  it('says what is wrong with a file and lets the user choose another', async () => {
    render(<ImportFileDialog {...handlers} />)
    choose(new File(['{kaputt'], 'x.json'))
    expect((await screen.findByRole('alert')).textContent).toBe('Die Datei ist beschädigt und lässt sich nicht lesen.')
    choose(recipes('Brot', 'Suppe'))
    expect(await screen.findByRole('group', { name: 'Rezepte' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each([1200, 375])(
    'several: all picked, known titles marked, only the chosen are created (%i px)',
    async (width) => {
      setViewport(width)
      const success = vi.spyOn(toast, 'success').mockImplementation(() => 0)
      const list = await review('Brot', 'Suppe', '{Vegan} Curry')
      expect(document.activeElement).toBe(button('Alle importieren'))
      expect(await list.findAllByText('Titel schon vorhanden')).toHaveLength(1)

      fireEvent.click(list.getByRole('checkbox', { name: /Suppe/ }))
      fireEvent.click(button('2 importieren'))
      await waitFor(() => expect(handlers.onFinished).toHaveBeenCalled())
      // The known title is only a hint.
      expect(created()).toEqual(['Brot', '{Vegan} Curry'])
      expect(success).toHaveBeenCalledWith('2 Rezepte importiert')
      expect(refreshTags).toHaveBeenCalled()
    },
  )

  it('„Keine“ leaves nothing to import', async () => {
    await review('Brot', 'Suppe')
    fireEvent.click(button('Keine'))
    expect(button('0 importieren').getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button('0 importieren'))
    expect(create).not.toHaveBeenCalled()
  })

  it('lists what failed and tries only that again', async () => {
    create.mockResolvedValueOnce({} as Recipe).mockRejectedValueOnce(new ApiError('Titel zu lang', 422, 'X', true))
    const list = await review('Brot', 'Suppe', 'Curry')
    fireEvent.click(button('Alle importieren'))

    expect((await screen.findByRole('alert')).textContent).toBe('2 Rezepte importiert, 1 fehlgeschlagen.')
    expect(list).toBeTruthy()
    const left = within(screen.getByRole('group', { name: 'Rezepte' }))
    expect(left.getAllByRole('checkbox')).toHaveLength(1)
    expect(left.getByText('Titel zu lang')).toBeTruthy()

    fireEvent.click(button('Erneut versuchen'))
    await waitFor(() => expect(handlers.onFinished).toHaveBeenCalled())
    expect(created()).toEqual(['Brot', 'Suppe', 'Curry', 'Suppe'])
  })

  it('„Erneut versuchen“ leaves a recipe whose rating failed alone; the end counts the missing ratings (#831)', async () => {
    const warning = vi.spyOn(toast, 'warning').mockImplementation(() => 0)
    const rate = vi.spyOn(foodly, 'rateImported').mockRejectedValueOnce(new ApiError('kaputt', 500)).mockResolvedValue()
    create
      .mockResolvedValueOnce({ id: 11 } as Recipe)
      .mockRejectedValueOnce(new ApiError('Titel zu lang', 422, 'X', true))
      .mockResolvedValueOnce({ id: 12 } as Recipe)
    render(<ImportFileDialog {...handlers} />)
    choose(
      foodlyFile([
        recipe({ name: 'Brot', rating: [{ user: 1, rating: 4 }] }),
        recipe({ name: 'Suppe', rating: [{ user: 1, rating: 3 }] }),
      ]),
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Alle importieren' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      '1 Rezept importiert, 1 fehlgeschlagen. 1 Bewertung konnte nicht übernommen werden.',
    )

    fireEvent.click(button('Erneut versuchen'))
    await waitFor(() => expect(handlers.onFinished).toHaveBeenCalled())
    expect(created()).toEqual(['Brot', 'Suppe', 'Suppe'])
    expect(rate.mock.calls).toEqual([
      [11, 4],
      [12, 3],
    ])
    expect(warning).toHaveBeenCalledWith('2 Rezepte importiert', {
      description: '1 Bewertung konnte nicht übernommen werden.',
    })
  })

  it('shows the progress; „Abbrechen“ keeps what exists and offers the rest', async () => {
    let answer!: (recipe: Recipe) => void
    create.mockResolvedValueOnce({} as Recipe).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await review('Brot', 'Suppe', 'Curry')
    fireEvent.click(button('Alle importieren'))
    expect(await screen.findByText('1 von 3 Rezepten')).toBeTruthy()
    expect(document.activeElement).toBe(button('Abbrechen'))

    fireEvent.click(button('Abbrechen'))
    expect(screen.getByText('Wird abgebrochen …')).toBeTruthy()
    answer({} as Recipe)
    expect((await screen.findByRole('alert')).textContent).toBe('2 Rezepte importiert, 1 noch offen.')
    expect(created()).toEqual(['Brot', 'Suppe'])
    expect(screen.getByRole('checkbox', { name: /Curry/ })).toBeTruthy()

    // Something was created: leaving goes on to the recipes, not back.
    fireEvent.click(button('Fertig'))
    expect(handlers.onFinished).toHaveBeenCalled()
    expect(handlers.onClose).not.toHaveBeenCalled()
  })

  it('leaving the page during the import still says what was created', async () => {
    const warning = vi.spyOn(toast, 'warning').mockImplementation(() => 0)
    let answer!: (recipe: Recipe) => void
    create.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const { unmount } = render(<ImportFileDialog {...handlers} />)
    choose(recipes('Brot', 'Suppe'))
    fireEvent.click(await screen.findByRole('button', { name: 'Alle importieren' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    unmount()
    answer({} as Recipe)
    await waitFor(() =>
      expect(warning).toHaveBeenCalledWith('Import abgebrochen', {
        description: '1 Rezept importiert, 1 noch offen.',
      }),
    )
    expect(created()).toEqual(['Brot'])
  })

  it('makes the tags of a single recipe known at once', async () => {
    render(<ImportFileDialog {...handlers} />)
    choose(new File([JSON.stringify({ '@type': 'Recipe', name: 'Brot', keywords: 'zzneu' })], 'r.json'))
    await waitFor(() => expect(handlers.onImported).toHaveBeenCalled())
    expect(addTag).toHaveBeenCalledWith('Zzneu')
  })

  it('imports nothing without the ingredient catalog, which can be loaded again', () => {
    ingredientsStatus = 'error'
    render(<ImportFileDialog {...handlers} />)
    expect((screen.getByLabelText('Datei auswählen') as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(button('Erneut versuchen'))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('works online only', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    render(<ImportFileDialog {...handlers} />)
    expect((screen.getByLabelText('Datei auswählen') as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByText('Importieren geht nur mit Internetverbindung.')).toBeTruthy()
  })
})
