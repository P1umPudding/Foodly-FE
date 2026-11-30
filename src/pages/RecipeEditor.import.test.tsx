// "Aus URL importieren" (#358) in the new-recipe editor: the page's schema.org/Recipe fills the draft, and imported
// nutrition is saved right after Anlegen.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider, toast } from '@postxl/ui-components'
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
import type { ImageRef, Recipe } from '../api/protocol'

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
const segment = (name: string) => screen.getByRole('radio', { name }) as HTMLButtonElement
const switchTo = (name: string) => fireEvent.click(segment(name))
const importButton = () => screen.getByRole('button', { name: 'Importieren' }) as HTMLButtonElement
const pasteSource = (text: string) =>
  fireEvent.change(screen.getByLabelText('Seitenquelltext einfügen'), { target: { value: text } })

beforeEach(() => {
  setViewport(1200)
  // Both fixtures name an image (#394): keep the tests that aren't about it off the network.
  vi.spyOn(foodly, 'importImage').mockRejectedValue(new Error('no image in this test'))
})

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

    fireEvent.change(await screen.findByLabelText('Seitenquelltext einfügen'), { target: { value: eatsmarter } })
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))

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
    let saved!: (r: 'saved') => void
    const save = vi
      .spyOn(foodly, 'saveImportedNutrition')
      .mockImplementation(() => new Promise((resolve) => (saved = resolve)))
    view()

    openImport()
    typeUrl('https://www.example.org/linsen')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))
    await waitFor(() => expect(value('Titel')).toBe('Linsensuppe mit Möhren'))
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))

    // The detail page reads the recipe on arrival, so it may only open once the nutrition is stored.
    await waitFor(() => expect(save).toHaveBeenCalled())
    await act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve()
    })
    expect(navigate).not.toHaveBeenCalled()
    await act(async () => saved('saved'))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/42', { replace: true }))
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

  it('still goes to the detail page when the nutrition is skipped offline, and says so', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(eatsmarter)
    vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: -1 } as Recipe)
    vi.spyOn(foodly, 'saveImportedNutrition').mockResolvedValue('skipped')
    const info = vi.spyOn(toast, 'info').mockImplementation(() => 0)
    view()

    openImport()
    typeUrl('https://www.example.org/linsen')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))
    await waitFor(() => expect(value('Titel')).toBe('Linsensuppe mit Möhren'))
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/-1', { replace: true }))
    expect(info).toHaveBeenCalledWith('Offline angelegt: Die Nährwerte der Quelle werden nicht übernommen.')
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

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/43', { replace: true }))
    expect(save).not.toHaveBeenCalled()
  })

  it('takes only a web address from the field as the source of a pasted page', async () => {
    view()
    openImport()
    typeUrl('kein link')
    switchTo('Quelltext einfügen')
    expect(screen.queryByText(/^Quelle:/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Seitenquelltext einfügen'), { target: { value: chefkoch } })
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))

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

// #403: free switching between the address and the pasted page source; a refused fetch leads to pasting.
describe('RecipeEditor · Import · Adresse oder Quelltext', () => {
  it('opens on the address, with the focus in its field', async () => {
    view()
    openImport()

    expect(segment('Adresse').getAttribute('aria-checked')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Webadresse des Rezepts')))
  })

  it('imports by address again after a look at the source field', async () => {
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(chefkoch)
    view()
    openImport()
    typeUrl('https://www.example.org/carbonara')

    switchTo('Quelltext einfügen')
    // The button follows the visible field only: the address doesn't count here.
    expect(importButton().disabled).toBe(true)
    pasteSource(eatsmarter)
    switchTo('Adresse')
    expect(importButton().disabled).toBe(false)
    fireEvent.click(importButton())

    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
    expect(fetchPage).toHaveBeenCalledWith('https://www.example.org/carbonara', expect.any(AbortSignal))
  })

  it('keeps both inputs when switching', () => {
    view()
    openImport()
    typeUrl('https://www.example.org/r')
    switchTo('Quelltext einfügen')
    pasteSource('<html>quelle</html>')

    switchTo('Adresse')
    expect(value('Webadresse des Rezepts')).toBe('https://www.example.org/r')
    switchTo('Quelltext einfügen')
    expect(value('Seitenquelltext einfügen')).toBe('<html>quelle</html>')
  })

  it('switches to pasting with a hint and a link when the browser may not fetch the page', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    view()
    openImport()
    typeUrl('https://www.eatsmarter.de/rezepte/linsensuppe')
    fireEvent.click(importButton())

    const field = await screen.findByLabelText('Seitenquelltext einfügen')
    expect(fetchSpy).toHaveBeenCalled()
    expect(segment('Quelltext einfügen').getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(field)
    const hint = document.getElementById(field.getAttribute('aria-describedby') ?? '')
    expect(hint?.textContent).toBe(
      'eatsmarter.de erlaubt keinen Abruf aus dem Browser. In der Foodly-App klappt es direkt. Hier: Seite öffnen (neuer Tab), ' +
        'Quelltext (Strg+U) kopieren und einfügen.',
    )
    const link = screen.getByRole('link', { name: /^Seite öffnen/ })
    expect(link.getAttribute('href')).toBe('https://www.eatsmarter.de/rezepte/linsensuppe')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Quelle: https://www.eatsmarter.de/rezepte/linsensuppe')).toBeTruthy()

    pasteSource(eatsmarter)
    fireEvent.click(importButton())

    await waitFor(() => expect(value('Titel')).toBe('Linsensuppe mit Möhren'))
    expect(screen.getByDisplayValue('https://www.eatsmarter.de/rezepte/linsensuppe')).toBeTruthy()
  })

  it('moves to the source field again on a second refusal of the same address', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    view()
    openImport()
    typeUrl('https://www.example.org/r')
    fireEvent.click(importButton())
    await screen.findByLabelText('Seitenquelltext einfügen')

    switchTo('Adresse')
    expect(screen.queryByRole('link', { name: /^Seite öffnen/ })).toBeNull()
    fireEvent.click(importButton())

    const field = await screen.findByLabelText('Seitenquelltext einfügen')
    await waitFor(() => expect(document.activeElement).toBe(field))
    expect(screen.getByRole('link', { name: /^Seite öffnen/ })).toBeTruthy()
  })

  it('drops the hint once the address changes', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    view()
    openImport()
    typeUrl('https://www.example.org/r')
    fireEvent.click(importButton())
    await screen.findByLabelText('Seitenquelltext einfügen')

    switchTo('Adresse')
    typeUrl('https://www.example.org/anders')
    switchTo('Quelltext einfügen')

    expect(screen.queryByRole('link', { name: /^Seite öffnen/ })).toBeNull()
    expect(screen.getByLabelText('Seitenquelltext einfügen').getAttribute('aria-describedby')).toBeNull()
  })

  it('stays on the address for other errors', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockRejectedValue(new ImportError('http'))
    view()
    openImport()
    typeUrl('https://www.example.org/r')
    fireEvent.click(importButton())

    expect((await screen.findByRole('alert')).textContent).toBe('Die Seite konnte nicht geladen werden.')
    expect(segment('Adresse').getAttribute('aria-checked')).toBe('true')
    // The field was disabled during the fetch; the focus comes back to it for a correction.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Webadresse des Rezepts')))
    switchTo('Quelltext einfügen')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('uses the typed address as the source of a pasted page', async () => {
    view()
    openImport()
    typeUrl('https://www.example.org/meine-carbonara')
    switchTo('Quelltext einfügen')

    expect(screen.getByText('Quelle: https://www.example.org/meine-carbonara')).toBeTruthy()
    pasteSource(chefkoch)
    fireEvent.click(importButton())

    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
    expect(screen.getByDisplayValue('https://www.example.org/meine-carbonara')).toBeTruthy()
    expect(screen.queryByDisplayValue('https://www.example.org/rezepte/carbonara')).toBeNull()
  })

  it('works the same in the phone sheet: focus on the address, then on the source after a refusal', async () => {
    setViewport(390)
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    view()
    openImport()

    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Webadresse des Rezepts')))
    typeUrl('https://www.example.org/r')
    fireEvent.click(importButton())

    const field = await screen.findByLabelText('Seitenquelltext einfügen')
    await waitFor(() => expect(document.activeElement).toBe(field))
    expect(screen.getByRole('link', { name: /^Seite öffnen/ })).toBeTruthy()
  })

  it('locks the switcher while the page loads', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockReturnValue(new Promise<string>(() => {}))
    view()
    openImport()
    typeUrl('https://www.example.org/r')
    fireEvent.click(importButton())

    await waitFor(() => expect(segment('Quelltext einfügen').disabled).toBe(true))
    expect(segment('Adresse').disabled).toBe(true)
  })
})

// #394: the source's image follows the import.
describe('RecipeEditor · Import · Bild der Quelle', () => {
  const importFrom = async (page: string) => {
    vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(page)
    view()
    openImport()
    typeUrl('https://www.example.org/carbonara')
    fireEvent.click(importButton())
    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
  }
  const createButton = () => screen.getByRole('button', { name: 'Anlegen' })

  it('takes the image as the main image and creates the recipe with it', async () => {
    const importImage = vi.spyOn(foodly, 'importImage').mockResolvedValue({ id: 77 } as ImageRef)
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 50 } as Recipe)
    vi.spyOn(foodly, 'saveImportedNutrition').mockResolvedValue('saved')
    await importFrom(chefkoch)

    expect(await screen.findByText('Hauptbild')).toBeTruthy()
    expect(importImage).toHaveBeenCalledWith('https://img.example.org/carbonara.jpg', expect.any(AbortSignal))
    fireEvent.click(createButton())

    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ mainImage: 77 })))
  })

  it('holds Anlegen while the image loads, until the user goes on without it', async () => {
    vi.spyOn(foodly, 'importImage').mockReturnValue(new Promise(() => {}))
    await importFrom(chefkoch)

    expect(screen.getByText(/Bild der Quelle wird übernommen/).closest('[role="status"]')).not.toBeNull()
    expect(createButton().getAttribute('aria-disabled')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Ohne Bild weiter' }))
    expect(createButton().getAttribute('aria-disabled')).toBe('false')
    expect(screen.queryByText(/Bild der Quelle wird übernommen/)).toBeNull()
    expect(document.activeElement).toBe(screen.getByLabelText('Fotos hinzufügen'))
  })

  it('drops an image that arrives after the user went on without it', async () => {
    let arrive: (image: ImageRef) => void = () => {}
    const importImage = vi
      .spyOn(foodly, 'importImage')
      .mockReturnValue(new Promise<ImageRef>((resolve) => (arrive = resolve)))
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 52 } as Recipe)
    vi.spyOn(foodly, 'saveImportedNutrition').mockResolvedValue('saved')
    await importFrom(chefkoch)

    fireEvent.click(screen.getByRole('button', { name: 'Ohne Bild weiter' }))
    expect(importImage.mock.calls[0][1].aborted).toBe(true)
    await act(async () => arrive({ id: 77 } as ImageRef))

    expect(screen.queryByText('Hauptbild')).toBeNull()
    fireEvent.click(createButton())
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ mainImage: null })))
  })

  it('takes the image from a pasted page source too', async () => {
    const importImage = vi.spyOn(foodly, 'importImage').mockReturnValue(new Promise(() => {}))
    view()
    openImport()
    switchTo('Quelltext einfügen')
    pasteSource(chefkoch)
    fireEvent.click(importButton())

    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
    expect(importImage).toHaveBeenCalledWith('https://img.example.org/carbonara.jpg', expect.any(AbortSignal))
  })

  it('imports the rest and says so when the image fails', async () => {
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 51 } as Recipe)
    vi.spyOn(foodly, 'saveImportedNutrition').mockResolvedValue('saved')
    await importFrom(chefkoch)

    const hint = await screen.findByText(/Bild konnte nicht übernommen werden\./)
    expect(hint.closest('[role="status"]')).not.toBeNull()
    const link = screen.getByRole('link', { name: /^Bild öffnen/ })
    expect(link.getAttribute('href')).toBe('https://img.example.org/carbonara.jpg')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(screen.queryByText('Hauptbild')).toBeNull()
    expect(screen.getByDisplayValue(/Bild: https:\/\/img\.example\.org\/carbonara\.jpg/)).toBeTruthy()

    fireEvent.click(createButton())
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ mainImage: null })))
  })

  it('fetches nothing when the source names no image', async () => {
    const importImage = vi.spyOn(foodly, 'importImage')
    await importFrom(chefkoch.replace('"image": "https://img.example.org/carbonara.jpg",', ''))

    expect(importImage).not.toHaveBeenCalled()
    expect(screen.queryByText(/Bild der Quelle|Bild konnte nicht/)).toBeNull()
  })
})
