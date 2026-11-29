// "Aus URL importieren" (#358) in the new-recipe editor: the page's schema.org/Recipe fills the draft, and imported
// nutrition is saved right after Anlegen.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeEditor } from './RecipeEditor'
import { foodly } from '../api'
import { ImportError } from '../api/importPage'
import { importedFromRecipe } from '../editor/imported'
import { extractRecipe } from '../import/jsonLd'
import { setViewport } from '../test/viewport'
import chefkoch from '../import/fixtures/chefkoch.html?raw'
import eatsmarter from '../import/fixtures/eatsmarter.json?raw'
import none from '../import/fixtures/none.html?raw'
import type { Recipe } from '../api/protocol'

const navigate = vi.fn()
let locationState: unknown = null

vi.mock('react-router', () => ({
  useParams: () => ({}),
  useNavigate: () => navigate,
  useLocation: () => ({ key: 'default', pathname: '/recipes/new', search: '', hash: '', state: locationState }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))

vi.mock('../catalog/CatalogProvider', () => ({
  useRefreshCategories: () => () => {},
  useTags: () => ({
    byId: { Hauptgericht: { id: 'Hauptgericht', svg: null }, Suppe: { id: 'Suppe', svg: null } },
    status: 'ready',
  }),
  useTag: () => undefined,
  useIngredients: () => ({ byId: { 1: { id: 1, name: 'Eier' } }, status: 'ready' }),
  useIngredient: () => undefined,
  useCurrentUserId: () => 1,
}))

const view = () =>
  render(
    <TooltipProvider>
      <RecipeEditor />
    </TooltipProvider>,
  )

const openImport = () => fireEvent.click(screen.getByRole('button', { name: 'URL' }))
const typeUrl = (url: string) =>
  fireEvent.change(screen.getByLabelText('Webadresse des Rezepts'), { target: { value: url } })
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value

beforeEach(() => setViewport(1200))

afterEach(() => {
  vi.restoreAllMocks()
  navigate.mockReset()
  locationState = null
})

describe('RecipeEditor · Aus URL importieren', () => {
  it('fills the draft from the fetched page', async () => {
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(chefkoch)
    view()

    openImport()
    typeUrl('https://www.example.org/rezepte/carbonara?ref=x')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))

    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
    expect(fetchPage).toHaveBeenCalledWith('https://www.example.org/rezepte/carbonara?ref=x', expect.any(AbortSignal))
    expect(value('Arbeitszeit')).toBe('15')
    expect(value('Gesamtzeit')).toBe('25')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByDisplayValue('https://www.example.org/rezepte/carbonara?ref=x')).toBeTruthy()
    expect(screen.getByDisplayValue('Spaghetti in Salzwasser kochen.')).toBeTruthy()
    expect(screen.getByDisplayValue('Speck anbraten.')).toBeTruthy()
    expect(screen.getAllByDisplayValue('Spaghetti').length).toBeGreaterThan(0)
  })

  it('offers pasting the page source when the site blocks the fetch, and imports from it', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockRejectedValue(new ImportError('blocked'))
    view()

    openImport()
    typeUrl('https://www.example.org/r')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Die Seite erlaubt keinen direkten Abruf aus dem Browser.',
    )
    fireEvent.change(screen.getByLabelText('Seitenquelltext einfügen'), { target: { value: eatsmarter } })
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))

    await waitFor(() => expect(value('Titel')).toBe('Linsensuppe mit Möhren'))
    // The address typed before wins over the page's own url.
    expect(screen.getByDisplayValue('https://www.example.org/r')).toBeTruthy()
  })

  it('offers URL and photo in one row on an editor that started empty', () => {
    view()
    const row = screen.getByTestId('new-recipe-options')
    expect(row.textContent).toContain('Neues Rezept aus …')
    expect(screen.getAllByTestId('new-recipe-options')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'URL' })).toBeTruthy()
    expect(screen.getByText('Foto')).toBeTruthy()
  })

  it('says so when the page has no recipe, and keeps the dialog open', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(none)
    view()

    openImport()
    typeUrl('https://www.example.org/ueber-uns')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Kein Rezept gefunden.')
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(value('Titel')).toBe('')
  })

  it('saves the imported nutrition right after Anlegen, before leaving', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(eatsmarter)
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 42 } as Recipe)
    const save = vi.spyOn(foodly, 'saveImportedNutrition').mockResolvedValue('saved')
    view()

    openImport()
    typeUrl('https://www.example.org/linsen')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))
    await waitFor(() => expect(value('Titel')).toBe('Linsensuppe mit Möhren'))
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/42/edit', { replace: true }))
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Linsensuppe mit Möhren',
        sizeNumber: 2,
        tags: ['Suppe'],
        source: 'https://www.example.org/linsen',
      }),
    )
    expect(save).toHaveBeenCalledWith(42, { kcal: 380, fat: 4, carbs: 55, protein: 22, sugar: 6, fiber: 12, salt: 2 })
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(
      navigate.mock.invocationCallOrder[navigate.mock.invocationCallOrder.length - 1],
    )
  })

  it('drops the imported nutrition when the recipe has no portion count at Anlegen', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(eatsmarter)
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 43 } as Recipe)
    const save = vi.spyOn(foodly, 'saveImportedNutrition').mockResolvedValue('saved')
    view()

    openImport()
    typeUrl('https://www.example.org/linsen')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))
    await waitFor(() => expect(value('Titel')).toBe('Linsensuppe mit Möhren'))
    fireEvent.change(screen.getByLabelText('Anzahl'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/43/edit', { replace: true }))
    expect(save).not.toHaveBeenCalled()
  })

  it('takes only a web address from the field as the source of a pasted page', async () => {
    view()
    openImport()
    typeUrl('kein link')
    fireEvent.click(screen.getByRole('button', { name: 'Stattdessen Seitenquelltext einfügen' }))
    fireEvent.change(screen.getByLabelText('Seitenquelltext einfügen'), { target: { value: chefkoch } })
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))

    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
    expect(screen.getByDisplayValue('https://www.example.org/rezepte/carbonara')).toBeTruthy()
  })

  it('starts from a URL import handed over in the router state, without the options row', () => {
    locationState = {
      imported: structuredClone(importedFromRecipe(extractRecipe(chefkoch), null, { tags: [], ingredients: [] })),
    }
    view()

    expect(value('Titel')).toBe('Spaghetti Carbonara')
    expect(screen.queryByTestId('new-recipe-options')).toBeNull()
  })
})
