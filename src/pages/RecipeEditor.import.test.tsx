// "Aus URL importieren" (#358) in the new-recipe editor: the page's schema.org/Recipe fills the draft, and imported
// nutrition goes out with the create (Anlegen). „Neues Rezept“ → „Aus Link“ opens it via `?import=url` (#644).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
import type { ImageRef, Recipe } from '../api/protocol'
import { fieldText } from '../test/tagField'

const navigate = vi.fn()
let locationState: unknown = null
let locationSearch = '?import=url'
let locationKey = 'default'

vi.mock('react-router', () => ({
  useParams: () => ({}),
  useNavigate: () => navigate,
  useLocation: () => ({
    key: locationKey,
    pathname: '/recipes/new',
    search: locationSearch,
    hash: '',
    state: locationState,
  }),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}))

vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
  useCategoryWriter: () => ({ patch: () => true, refresh: () => {}, reorder: async () => {} }),
  useRefreshCategories: () => () => {},
  useTags: () => ({
    byId: { Hauptgericht: { id: 'Hauptgericht', svg: null }, Suppe: { id: 'Suppe', svg: null } },
    list: [
      { id: 'Hauptgericht', svg: null },
      { id: 'Suppe', svg: null },
    ],
    status: 'ready',
    hasLocal: () => false,
    refresh: () => {},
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

const typeUrl = (url: string) =>
  fireEvent.change(screen.getByLabelText('Webadresse des Rezepts'), { target: { value: url } })
const value = (label: string) => {
  const el = screen.getByLabelText(label)
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : fieldText(el)
}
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
  locationSearch = '?import=url'
  locationKey = 'default'
})

describe('RecipeEditor · Aus URL importieren', () => {
  it('fills the draft from the fetched page', async () => {
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(chefkoch)
    view()

    typeUrl('https://www.example.org/rezepte/carbonara?ref=x')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))

    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
    expect(fetchPage).toHaveBeenCalledWith('https://www.example.org/rezepte/carbonara?ref=x', expect.any(AbortSignal))
    expect(value('Arbeitszeit')).toBe('15')
    expect(value('Gesamtzeit')).toBe('25')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByDisplayValue('https://www.example.org/rezepte/carbonara?ref=x')).toBeTruthy()
    expect(fieldText(screen.getByRole('textbox', { name: 'Schritt 1' }))).toBe('Spaghetti in Salzwasser kochen.')
    expect(fieldText(screen.getByRole('textbox', { name: 'Schritt 2' }))).toBe('Speck anbraten.')
    expect(screen.getAllByDisplayValue('Spaghetti').length).toBeGreaterThan(0)
  })

  it('offers pasting the page source when the site blocks the fetch, and imports from it', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockRejectedValue(new ImportError('blocked'))
    view()

    typeUrl('https://www.example.org/r')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))

    fireEvent.change(await screen.findByLabelText('Seitenquelltext einfügen'), { target: { value: eatsmarter } })
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))

    await waitFor(() => expect(value('Titel')).toBe('Linsensuppe mit Möhren'))
    // The address typed before wins over the page's own url.
    expect(screen.getByDisplayValue('https://www.example.org/r')).toBeTruthy()
  })

  it('offers no import of its own on an empty new recipe: that lives in the „Neues Rezept“ menu now (#644)', () => {
    locationSearch = ''
    view()
    expect(screen.getByLabelText('Titel')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText('Neues Rezept aus …')).toBeNull()
    expect(screen.queryByRole('button', { name: 'URL' })).toBeNull()
    expect(screen.queryByRole('button', { name: /import/i })).toBeNull()
  })

  it('does not open the import on a copy, even with ?import=url', () => {
    vi.spyOn(foodly, 'getRecipe').mockReturnValue(new Promise(() => {}))
    locationSearch = '?import=url&copyOf=5'
    view()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('goes back to where the menu was opened when the import is cancelled', () => {
    locationKey = 'opened-from-list'
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(navigate).toHaveBeenCalledWith(-1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('stays on an empty new recipe when a cancelled import has no app history behind it', () => {
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(navigate).toHaveBeenCalledWith('/recipes/new', { replace: true })
  })

  it('fills in and fetches a link shared to Foodly right away (#645)', async () => {
    locationSearch = '?import=url&url=' + encodeURIComponent('https://www.example.org/carbonara?x=1')
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(chefkoch)
    view()

    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(fetchPage).toHaveBeenCalledWith('https://www.example.org/carbonara?x=1', expect.any(AbortSignal))
  })

  it('ignores a shared value that is no web address', () => {
    locationSearch = '?import=url&url=' + encodeURIComponent('javascript:alert(1)')
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage')
    view()
    expect(value('Webadresse des Rezepts')).toBe('')
    expect(fetchPage).not.toHaveBeenCalled()
  })

  it('stays in the editor after a successful import', async () => {
    locationKey = 'opened-from-list'
    vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(chefkoch)
    view()
    typeUrl('https://www.example.org/carbonara')
    fireEvent.click(importButton())
    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
    expect(navigate).not.toHaveBeenCalled()
  })

  it('says so when the page has no recipe, and keeps the dialog open', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(none)
    view()

    typeUrl('https://www.example.org/ueber-uns')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Kein Rezept gefunden. Diese Seite stellt ihr Rezept nicht maschinenlesbar bereit. Du kannst es als Foto importieren.',
    )
    // The way on (#538): the photo import.
    expect(screen.getByRole('link', { name: 'als Foto importieren' }).getAttribute('href')).toBe('/recipes/new/photo')
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(value('Titel')).toBe('')
  })

  it('keeps the source field at a fixed, capped size so a long paste can’t widen the dialog (#785)', () => {
    for (const width of [1200, 360]) {
      setViewport(width)
      const { unmount } = view()
      switchTo('Quelltext einfügen')
      pasteSource('{"@context":"https://schema.org","recipeIngredient":"' + 'x'.repeat(6000) + '"}')
      const field = screen.getByLabelText('Seitenquelltext einfügen')
      const classes = field.className.split(/\s+/)
      // postxl sizes it to its content; that class must be gone, not just outvoted.
      expect(classes).not.toContain('field-sizing-content')
      expect(classes).toEqual(
        expect.arrayContaining(['field-sizing-fixed', 'max-h-[40vh]', 'min-w-0', 'overflow-y-auto', 'wrap-break-word']),
      )
      expect(field.closest('form')?.className.split(/\s+/)).toContain('min-w-0')
      // Still the 6 rows; the buttons stay in the form.
      expect(field.getAttribute('rows')).toBe('6')
      expect(importButton().closest('form')).toBe(field.closest('form'))
      unmount()
    }
  })

  it('points to the photo import when a pasted source has no recipe either', () => {
    view()

    switchTo('Quelltext einfügen')
    pasteSource(none)
    fireEvent.click(importButton())

    expect(screen.getByRole('alert').textContent).toBe(
      'Kein Rezept gefunden. Im eingefügten Text steckt kein maschinenlesbares Rezept. Du kannst es als Foto importieren.',
    )
    expect(screen.getByRole('link', { name: 'als Foto importieren' }).getAttribute('href')).toBe('/recipes/new/photo')
  })

  it('says it works with most recipe sites, not a fixed list', () => {
    view()

    expect(screen.getByRole('dialog').textContent).toContain(
      'Funktioniert mit den meisten Rezeptseiten, z. B. Chefkoch, Lecker und vielen Food-Blogs.',
    )
  })

  it('shows no photo link for other failures', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockRejectedValue(new Error('Netzwerkfehler.'))
    view()

    typeUrl('https://www.example.org/r')
    fireEvent.click(importButton())

    expect((await screen.findByRole('alert')).textContent).toBe('Netzwerkfehler.')
    expect(screen.queryByRole('link', { name: 'als Foto importieren' })).toBeNull()
  })

  it('sends the imported nutrition with Anlegen', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(eatsmarter)
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 42 } as Recipe)
    view()

    typeUrl('https://www.example.org/linsen')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))
    await waitFor(() => expect(value('Titel')).toBe('Linsensuppe mit Möhren'))
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/42', { replace: true }))
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Linsensuppe mit Möhren',
        sizeNumber: 2,
        tags: ['Suppe'],
        source: 'https://www.example.org/linsen',
        nutrition: { kcal: 380, fat: 4, carbs: 55, protein: 22, sugar: 6, fiber: 12, salt: 2 },
      }),
    )
  })

  it('drops the imported nutrition when the recipe has no portion count at Anlegen', async () => {
    vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(eatsmarter)
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 43 } as Recipe)
    view()

    typeUrl('https://www.example.org/linsen')
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))
    await waitFor(() => expect(value('Titel')).toBe('Linsensuppe mit Möhren'))
    fireEvent.change(screen.getByLabelText('Anzahl'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/recipes/43', { replace: true }))
    expect(create.mock.calls[0][0]).not.toHaveProperty('nutrition')
  })

  it('takes only a web address from the field as the source of a pasted page', async () => {
    view()
    typeUrl('kein link')
    switchTo('Quelltext einfügen')
    expect(screen.queryByText(/^Quelle:/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Seitenquelltext einfügen'), { target: { value: chefkoch } })
    fireEvent.click(screen.getByRole('button', { name: 'Importieren' }))

    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
    expect(screen.getByDisplayValue('https://www.example.org/rezepte/carbonara')).toBeTruthy()
  })

  it('starts from an import handed over in the router state', () => {
    locationSearch = ''
    locationState = {
      imported: structuredClone(importedFromRecipe(extractRecipe(chefkoch), null, { tags: [], ingredients: [] })),
    }
    view()

    expect(value('Titel')).toBe('Spaghetti Carbonara')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

// #403: free switching between the address and the pasted page source; a refused fetch leads to pasting.
// The backend answers POST /import/page with IMPORT_FETCH_FAILED (#478).
function serverCantFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(JSON.stringify({ error: { code: 'IMPORT_FETCH_FAILED', message: 'failed' } }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      }),
  )
}

describe('RecipeEditor · Import · Adresse oder Quelltext', () => {
  it('opens on the address, with the focus in its field', async () => {
    view()

    expect(segment('Adresse').getAttribute('aria-checked')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Webadresse des Rezepts')))
  })

  it('imports by address again after a look at the source field', async () => {
    const fetchPage = vi.spyOn(foodly, 'fetchRecipePage').mockResolvedValue(chefkoch)
    view()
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
    typeUrl('https://www.example.org/r')
    switchTo('Quelltext einfügen')
    pasteSource('<html>quelle</html>')

    switchTo('Adresse')
    expect(value('Webadresse des Rezepts')).toBe('https://www.example.org/r')
    switchTo('Quelltext einfügen')
    expect(value('Seitenquelltext einfügen')).toBe('<html>quelle</html>')
  })

  it('switches to pasting with a hint and a link when the browser may not fetch the page (mock mode)', async () => {
    const fetchSpy = vi.spyOn(foodly, 'fetchRecipePage').mockRejectedValue(new ImportError('blocked'))
    view()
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

  it('switches to pasting with a hint and a link when the server could not fetch the page', async () => {
    serverCantFetch()
    view()
    typeUrl('https://www.eatsmarter.de/rezepte/linsensuppe')
    fireEvent.click(importButton())

    const field = await screen.findByLabelText('Seitenquelltext einfügen')
    expect(document.activeElement).toBe(field)
    const hint = document.getElementById(field.getAttribute('aria-describedby') ?? '')
    expect(hint?.textContent).toBe(
      'eatsmarter.de konnte von Foodly nicht geladen werden. Versuch es selbst: Seite öffnen (neuer Tab), ' +
        'Quelltext (Strg+U) kopieren und einfügen.',
    )
    expect(screen.getByRole('link', { name: /^Seite öffnen/ }).getAttribute('href')).toBe(
      'https://www.eatsmarter.de/rezepte/linsensuppe',
    )
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows „Die Seite konnte nicht geladen werden.“ when the server refuses the address', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'IMPORT_BLOCKED', message: 'blocked' } }), {
        status: 422,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    view()
    typeUrl('http://10.0.0.1/rezept')
    fireEvent.click(importButton())

    expect((await screen.findByRole('alert')).textContent).toBe('Die Seite konnte nicht geladen werden.')
    expect(segment('Adresse').getAttribute('aria-checked')).toBe('true')
  })

  it('moves to the source field again on a second refusal of the same address', async () => {
    serverCantFetch()
    view()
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
    serverCantFetch()
    view()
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
    serverCantFetch()
    view()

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
    typeUrl('https://www.example.org/carbonara')
    fireEvent.click(importButton())
    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
  }
  const createButton = () => screen.getByRole('button', { name: 'Anlegen' })

  it('takes the image as the main image and creates the recipe with it', async () => {
    const importImage = vi.spyOn(foodly, 'importImage').mockResolvedValue({ id: 77 } as ImageRef)
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 50 } as Recipe)
    await importFrom(chefkoch)

    expect(await screen.findByText('Titelbild')).toBeTruthy()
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
    await importFrom(chefkoch)

    fireEvent.click(screen.getByRole('button', { name: 'Ohne Bild weiter' }))
    expect(importImage.mock.calls[0][1].aborted).toBe(true)
    await act(async () => arrive({ id: 77 } as ImageRef))

    expect(screen.queryByText('Titelbild')).toBeNull()
    fireEvent.click(createButton())
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ mainImage: null })))
  })

  it('takes the image from a pasted page source too', async () => {
    const importImage = vi.spyOn(foodly, 'importImage').mockReturnValue(new Promise(() => {}))
    view()
    switchTo('Quelltext einfügen')
    pasteSource(chefkoch)
    fireEvent.click(importButton())

    await waitFor(() => expect(value('Titel')).toBe('Spaghetti Carbonara'))
    expect(importImage).toHaveBeenCalledWith('https://img.example.org/carbonara.jpg', expect.any(AbortSignal))
  })

  it('imports the rest and says so when the image fails', async () => {
    const create = vi.spyOn(foodly, 'createRecipe').mockResolvedValue({ id: 51 } as Recipe)
    await importFrom(chefkoch)

    const hint = await screen.findByText(/Bild konnte nicht übernommen werden\./)
    expect(hint.closest('[role="status"]')).not.toBeNull()
    const link = screen.getByRole('link', { name: /^Bild öffnen/ })
    expect(link.getAttribute('href')).toBe('https://img.example.org/carbonara.jpg')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(screen.queryByText('Titelbild')).toBeNull()
    expect(fieldText(screen.getByRole('textbox', { name: 'Notiz 1' }))).toMatch(
      /Bild: https:\/\/img\.example\.org\/carbonara\.jpg/,
    )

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
