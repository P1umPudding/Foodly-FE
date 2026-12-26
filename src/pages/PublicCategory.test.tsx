import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { ApiError, foodly } from '../api'
import type { PublicCategory, PublicCategoryRecipe, PublicRecipe, Recipe } from '../api/protocol'
import { takeArrivalToast } from '../lib/arrivalToast'
import { setViewport } from '../test/viewport'
import { ThemeProvider } from '../theme/ThemeProvider'

const tile = (id: number, name: string, more: Partial<PublicCategoryRecipe> = {}): PublicCategoryRecipe => ({
  id,
  name,
  tags: [],
  time: null,
  workMinutes: null,
  overallMinutes: null,
  mainImage: null,
  ...more,
})
const CATEGORY: PublicCategory = {
  name: 'Favoriten',
  color: '#e11d48',
  colorLight: null,
  colorDark: null,
  owner: { displayName: 'Anna' },
  recipes: [
    tile(7, 'Ofengemüse', { overallMinutes: 45, mainImage: { id: 3, hash: 'ab12', name: null } }),
    tile(8, 'Spaghetti {vegan}'),
  ],
}
const RECIPE: PublicRecipe = {
  name: 'Ofengemüse',
  author: { displayName: 'Ben' },
  tags: [],
  source: null,
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: 2,
  sizeText: null,
  sizeNote: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [],
  nutrition: null,
  updatedAt: null,
}
const UNKNOWN = 'Diesen Link gibt es nicht.'
const GONE = 'Dieser Link ist abgelaufen oder wurde zurückgezogen.'
const MISSING = 'Dieses Rezept ist nicht mehr in der Kategorie.'
const TAKE = 'In mein Foodly übernehmen'
type Session = ReturnType<typeof foodly.auth.session>

let session: Session
let notify: () => void
let path: string
let back: () => void

function Path() {
  path = useLocation().pathname
  const navigate = useNavigate()
  back = () => void navigate(-1)
  return null
}

function open(entry = '/c/tok') {
  return render(
    <ThemeProvider>
      <MemoryRouter useTransitions={false} initialEntries={[entry]}>
        <App />
        <Path />
      </MemoryRouter>
    </ThemeProvider>,
  )
}
const search = () => screen.findByRole('textbox', { name: 'In „Favoriten“ suchen' })
const readCategory = () => vi.spyOn(foodly, 'publicCategory')
const readRecipe = () => vi.spyOn(foodly, 'publicCategoryRecipe')

describe('public category (#881)', () => {
  beforeEach(() => {
    setViewport(1280)
    sessionStorage.clear()
    session = null
    const listeners = new Set<() => void>()
    notify = () => listeners.forEach((fn) => fn())
    vi.spyOn(foodly.auth, 'session').mockImplementation(() => session)
    vi.spyOn(foodly.auth, 'subscribe').mockImplementation((fn) => {
      const listener = fn as () => void
      listeners.add(listener)
      return () => listeners.delete(listener)
    })
    readCategory().mockResolvedValue(CATEGORY)
    readRecipe().mockResolvedValue(RECIPE)
  })
  afterEach(() => {
    takeArrivalToast()
    vi.restoreAllMocks()
  })

  it('lists the recipes with picture, name and time, without a request that needs a session', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const signedIn = [
      vi.spyOn(foodly, 'me'),
      vi.spyOn(foodly, 'listTags'),
      vi.spyOn(foodly, 'listCategories'),
      vi.spyOn(foodly, 'getUsers'),
    ]
    const { container } = open()
    expect(await screen.findByRole('heading', { level: 1, name: 'Favoriten' })).toBeTruthy()
    expect(screen.getByText('Mit Foodly geteilt von Anna')).toBeTruthy()
    expect(screen.getByText('2 Rezepte')).toBeTruthy()
    const first = screen.getByRole('link', { name: /Ofengemüse/ })
    expect(first.getAttribute('href')).toBe('/c/tok/recipes/7')
    expect(first.textContent).toContain('45 min')
    // The browser fetches a picture only near the screen.
    expect(first.querySelector('img')?.getAttribute('loading')).toBe('lazy')
    expect(container.textContent).toContain('Spaghetti vegan')
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex')
    fireEvent.click(first)
    await screen.findByRole('heading', { level: 1, name: 'Ofengemüse' })
    for (const call of signedIn) expect(call).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('searches the names', async () => {
    open()
    fireEvent.change(await search(), { target: { value: 'gemuse' } })
    expect(screen.getByRole('link', { name: /Ofengemüse/ })).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Spaghetti/ })).toBeNull()
    fireEvent.change(await search(), { target: { value: 'xyz' } })
    expect(screen.getByText('Nichts gefunden für „xyz“')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Suche leeren' })[1])
    expect(screen.getByRole('link', { name: /Spaghetti/ })).toBeTruthy()
  })

  it('says so when nothing is public', async () => {
    readCategory().mockResolvedValue({ ...CATEGORY, recipes: [] })
    open()
    expect(await screen.findByText('In dieser Kategorie ist noch nichts öffentlich.')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it.each([
    [404, UNKNOWN],
    [410, GONE],
  ])('says what happened to the link on %i', async (status, text) => {
    readCategory().mockRejectedValue(new ApiError('x', status))
    open()
    expect((await screen.findByRole('alert')).textContent).toBe(text)
  })

  it('retries any other error', async () => {
    readCategory().mockRejectedValueOnce(new ApiError('x', 429))
    open()
    expect(await screen.findByText('Kategorie konnte nicht geladen werden')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Favoriten' })).toBeTruthy()
  })

  it('comes back from a recipe to the same search and scroll position, without loading again', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const read = readCategory()
    open()
    fireEvent.change(await search(), { target: { value: 'ofen' } })
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(640)
    fireEvent.scroll(window)
    fireEvent.click(screen.getByRole('link', { name: /Ofengemüse/ }))
    expect(await screen.findByText('Mit Foodly geteilt von Ben')).toBeTruthy()
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, left: 0, behavior: 'instant' })
    fireEvent.click(screen.getByRole('link', { name: 'Zurück zu „Favoriten“' }))
    expect(((await search()) as HTMLInputElement).value).toBe('ofen')
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 640, left: 0, behavior: 'instant' })
    expect(read).toHaveBeenCalledOnce()
  })

  it('piles up no history entries, also after a change of the size', async () => {
    render(
      <ThemeProvider>
        <MemoryRouter useTransitions={false} initialEntries={['/datenschutz', '/c/tok']} initialIndex={1}>
          <App />
          <Path />
        </MemoryRouter>
      </ThemeProvider>,
    )
    fireEvent.click(await screen.findByRole('link', { name: /Ofengemüse/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Mehr' }))
    fireEvent.click(screen.getByRole('link', { name: 'Zurück zu „Favoriten“' }))
    await search()
    act(() => back())
    expect(path).toBe('/datenschutz')
  })

  it('finds the search and scroll position again after the page was left, e.g. for the sign-in', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const first = open()
    fireEvent.change(await search(), { target: { value: 'ofen' } })
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(640)
    fireEvent.scroll(window)
    first.unmount()
    open('/c/tok/recipes/7')
    fireEvent.click(await screen.findByRole('link', { name: 'Zurück zur Kategorie' }))
    expect(((await search()) as HTMLInputElement).value).toBe('ofen')
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 640, left: 0, behavior: 'instant' })
  })

  it('another link starts at the top', async () => {
    sessionStorage.setItem('publicCategory:place', JSON.stringify({ token: 'other', query: 'ofen', y: 640 }))
    open()
    expect(((await search()) as HTMLInputElement).value).toBe('')
  })

  it('no longer shows the list once a recipe found the link ended', async () => {
    readRecipe().mockRejectedValue(new ApiError('x', 410))
    open()
    fireEvent.click(await screen.findByRole('link', { name: /Ofengemüse/ }))
    await screen.findByText(GONE)
    act(() => back())
    expect(path).toBe('/c/tok')
    expect(screen.getByRole('alert').textContent).toBe(GONE)
  })

  it('opened directly, a recipe loads the category only on the way back', async () => {
    const read = readCategory()
    open('/c/tok/recipes/7')
    expect(await screen.findByRole('heading', { level: 1, name: 'Ofengemüse' })).toBeTruthy()
    expect(read).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('link', { name: 'Zurück zur Kategorie' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Favoriten' })).toBeTruthy()
  })

  it('a recipe shows the form of the size', async () => {
    readRecipe().mockResolvedValue({ ...RECIPE, sizeNote: '1 Blech' })
    open('/c/tok/recipes/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Mehr' }))
    expect(screen.getByText('1 Blech')).toBeTruthy()
  })

  it('a recipe no longer in the category says so and leads back to a list without it', async () => {
    open()
    const link = await screen.findByRole('link', { name: /Ofengemüse/ })
    readRecipe().mockRejectedValue(new ApiError('x', 404))
    readCategory().mockResolvedValue({ ...CATEGORY, recipes: [CATEGORY.recipes[1]] })
    fireEvent.click(link)
    expect((await screen.findByRole('alert')).textContent).toBe(MISSING)
    fireEvent.click(screen.getByRole('link', { name: 'Zurück zu „Favoriten“' }))
    expect(await screen.findByText('1 Rezept')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Ofengemüse/ })).toBeNull()
  })

  it.each([
    [404, UNKNOWN],
    [410, GONE],
  ])('a recipe behind a link that answers %i offers no way back', async (status, text) => {
    readRecipe().mockRejectedValue(new ApiError('x', status))
    readCategory().mockRejectedValue(new ApiError('x', status))
    open('/c/tok/recipes/7')
    expect((await screen.findByRole('alert')).textContent).toBe(text)
    expect(screen.queryByRole('link', { name: /Zurück/ })).toBeNull()
  })

  it('asks for no recipe when the address has no id', async () => {
    const read = readRecipe()
    open('/c/tok/recipes/abc')
    expect((await screen.findByRole('alert')).textContent).toBe(MISSING)
    expect(read).not.toHaveBeenCalled()
  })

  describe('taking a recipe over', () => {
    it('signed in: opens the own copy', async () => {
      session = { userId: 1, email: 'ben@example.com' } as Session
      const copy = vi.spyOn(foodly, 'copyFromPublicLink').mockResolvedValue({ id: 42 } as Recipe)
      open('/c/tok/recipes/7')
      fireEvent.click(await screen.findByRole('button', { name: TAKE }))
      await waitFor(() => expect(path).toBe('/recipes/42'))
      expect(copy).toHaveBeenCalledExactlyOnceWith({ categoryToken: 'tok', recipeId: 7 })
    })

    it('signed out: leads to the sign-in and back to the recipe', async () => {
      const copy = vi.spyOn(foodly, 'copyFromPublicLink')
      open('/c/tok/recipes/7')
      fireEvent.click(await screen.findByRole('link', { name: TAKE }))
      expect(await screen.findByRole('heading', { level: 1, name: 'Anmelden' })).toBeTruthy()
      session = { userId: 1, email: 'ben@example.com' } as Session
      act(() => notify())
      expect(await screen.findByRole('button', { name: TAKE })).toBeTruthy()
      expect(path).toBe('/c/tok/recipes/7')
      expect(copy).not.toHaveBeenCalled()
    })

    it('keeps the recipe when it cannot find out why the copy failed', async () => {
      session = { userId: 1, email: 'ben@example.com' } as Session
      vi.spyOn(foodly, 'copyFromPublicLink').mockRejectedValue(new ApiError('x', 404))
      readCategory().mockRejectedValue(new ApiError('x', 429))
      open('/c/tok/recipes/7')
      fireEvent.click(await screen.findByRole('button', { name: TAKE }))
      expect((await screen.findByRole('alert')).textContent).toContain('Übernehmen hat nicht geklappt.')
      expect(screen.getByRole('heading', { level: 1, name: 'Ofengemüse' })).toBeTruthy()
    })

    it.each([
      ['the recipe left the category', 404, null, MISSING, 'Zurück zu „Favoriten“'],
      ['the link ended', 410, null, GONE, 'Zur Startseite'],
      ['the link is unknown', 404, 404, UNKNOWN, 'Zur Startseite'],
    ])('says when %s and focuses the way out', async (_what, status, categoryStatus, text, exit) => {
      session = { userId: 1, email: 'ben@example.com' } as Session
      vi.spyOn(foodly, 'copyFromPublicLink').mockRejectedValue(new ApiError('x', status))
      if (categoryStatus) readCategory().mockRejectedValue(new ApiError('x', categoryStatus))
      open('/c/tok/recipes/7')
      fireEvent.click(await screen.findByRole('button', { name: TAKE }))
      expect((await screen.findByRole('alert')).textContent).toBe(text)
      expect(document.activeElement).toBe(screen.getByRole('link', { name: exit }))
    })
  })
})
