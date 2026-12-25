import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { ApiError, foodly } from '../api'
import { NetworkError } from '../api/http'
import type { PublicRecipe, Recipe, User } from '../api/protocol'
import { SESSION_EXPIRED } from '../components/auth/texts'
import { takeArrivalToast } from '../lib/arrivalToast'
import { setViewport } from '../test/viewport'
import { ThemeProvider } from '../theme/ThemeProvider'

const RECIPE: PublicRecipe = {
  name: 'Ofengemüse',
  author: { displayName: 'Anna' },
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
const COPY = { id: 42 } as Recipe
const SESSION = { userId: 1, email: 'ben@example.com' }
type Session = ReturnType<typeof foodly.auth.session>

let session: Session
let notify: () => void
let path: string

function Path() {
  path = useLocation().pathname + useLocation().search
  return null
}

function open(entry = '/r/tok') {
  return render(
    <ThemeProvider>
      <MemoryRouter useTransitions={false} initialEntries={[entry]}>
        <App />
        <Path />
      </MemoryRouter>
    </ThemeProvider>,
  )
}
const LABEL = 'In mein Foodly übernehmen'
const button = () => screen.findByRole('button', { name: LABEL })

describe('taking over a public recipe (#876)', () => {
  beforeEach(() => {
    setViewport(1280)
    session = SESSION as Session
    const listeners = new Set<() => void>()
    notify = () => listeners.forEach((fn) => fn())
    vi.spyOn(foodly.auth, 'session').mockImplementation(() => session)
    vi.spyOn(foodly.auth, 'subscribe').mockImplementation((fn) => {
      const listener = fn as () => void
      listeners.add(listener)
      return () => listeners.delete(listener)
    })
    vi.spyOn(foodly, 'publicRecipe').mockResolvedValue(RECIPE)
  })
  afterEach(() => {
    takeArrivalToast()
    vi.restoreAllMocks()
  })

  it('opens the own copy with a toast', async () => {
    vi.spyOn(foodly, 'me').mockResolvedValue({ id: 1, name: 'Ben', profilePicture: null } as User)
    const copy = vi.spyOn(foodly, 'copyFromPublicLink').mockResolvedValue(COPY)
    open()
    fireEvent.click(await button())
    await waitFor(() => expect(path).toBe('/recipes/42'))
    expect(copy).toHaveBeenCalledExactlyOnceWith({ recipeToken: 'tok' })
    expect(await screen.findByText('In dein Foodly übernommen')).toBeTruthy()
  })

  it('makes one copy on a double click', async () => {
    let answer!: (r: Recipe) => void
    const copy = vi.spyOn(foodly, 'copyFromPublicLink').mockReturnValue(new Promise((resolve) => (answer = resolve)))
    open()
    fireEvent.click(await button())
    fireEvent.click(await button())
    expect(copy).toHaveBeenCalledOnce()
    await act(async () => answer(COPY))
    expect(path).toBe('/recipes/42')
  })

  it('signed out: leads to the sign-in and back to the recipe at its size, and copies only on another tap', async () => {
    session = null
    const copy = vi.spyOn(foodly, 'copyFromPublicLink').mockResolvedValue(COPY)
    open('/r/tok?size=4')
    fireEvent.click(await screen.findByRole('link', { name: LABEL }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Anmelden' })).toBeTruthy()
    session = SESSION as Session
    act(() => notify())
    await waitFor(() => expect(path).toBe('/r/tok?size=4'))
    expect(await button()).toBeTruthy()
    expect(copy).not.toHaveBeenCalled()
    fireEvent.click(await button())
    await waitFor(() => expect(path).toBe('/recipes/42'))
  })

  it.each([
    [404, 'Diesen Link gibt es nicht.'],
    [410, 'Dieser Link ist abgelaufen oder wurde zurückgezogen.'],
  ])('shows what happened to the link on %i', async (status, text) => {
    vi.spyOn(foodly, 'copyFromPublicLink').mockRejectedValue(new ApiError('x', status))
    open()
    fireEvent.click(await button())
    expect((await screen.findByRole('alert')).textContent).toBe(text)
    expect(screen.queryByText('Ofengemüse')).toBeNull()
    expect(path).toBe('/r/tok')
    // Its button is gone; the way out has the focus.
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Zur Startseite' }))
  })

  it('keeps the recipe after a network error and can try again', async () => {
    vi.spyOn(foodly, 'copyFromPublicLink')
      .mockRejectedValueOnce(new NetworkError(new TypeError('x')))
      .mockResolvedValueOnce(COPY)
    open()
    fireEvent.click(await button())
    expect((await screen.findByRole('alert')).textContent).toContain('Übernehmen hat nicht geklappt.')
    fireEvent.click(await button())
    await waitFor(() => expect(path).toBe('/recipes/42'))
  })

  it('says so and leads to the sign-in when the session ends while copying', async () => {
    vi.spyOn(foodly, 'copyFromPublicLink').mockImplementation(async () => {
      session = null
      vi.spyOn(foodly.auth, 'sessionEnd').mockReturnValue({ reason: 'expired', email: SESSION.email })
      notify()
      throw new ApiError('x', 401, 'UNAUTHORIZED', true)
    })
    open()
    fireEvent.click(await button())
    expect((await screen.findByRole('alert')).textContent).toBe(SESSION_EXPIRED)
    fireEvent.click(screen.getByRole('link', { name: LABEL }))
    expect(await screen.findByDisplayValue(SESSION.email)).toBeTruthy()
  })

  it('is locked without network and says so', async () => {
    const copy = vi.spyOn(foodly, 'copyFromPublicLink').mockResolvedValue(COPY)
    open()
    const take = await button()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    act(() => void window.dispatchEvent(new Event('offline')))
    fireEvent.click(take)
    expect(copy).not.toHaveBeenCalled()
    expect(take.getAttribute('aria-describedby')).toBe(
      screen.getByText('Übernehmen geht nur mit Internetverbindung.').id,
    )
  })

  it('offers the way into the app instead of „Anmelden“ to someone signed in', async () => {
    open()
    await button()
    expect(screen.queryByRole('link', { name: 'Anmelden' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Zur Startseite' }).getAttribute('href')).toBe('/')
  })
})
