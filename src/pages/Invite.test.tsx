import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { ApiError, foodly } from '../api'
import { NetworkError } from '../api/http'
import type { AcceptedInvite, InvitePreview, User } from '../api/protocol'
import { takeArrivalToast } from '../lib/arrivalToast'
import { setViewport } from '../test/viewport'
import { SESSION_EXPIRED } from '../components/auth/texts'
import { ThemeProvider } from '../theme/ThemeProvider'

const INVITE: InvitePreview = {
  kind: 'recipe',
  title: 'Ofengemüse {vegan}',
  image: { id: 3, hash: 'ab12', name: null },
  recipeCount: null,
  role: 'editor',
  inviter: { displayName: 'Anna' },
  expiresAt: null,
}
const ACCEPTED: AcceptedInvite = { kind: 'recipe', id: 3, role: 'editor', changed: true }
const SESSION = { userId: 1, email: 'ben@example.com' }
type Session = ReturnType<typeof foodly.auth.session>

let session: Session
let notify: () => void
let path: string

function Path() {
  path = useLocation().pathname + useLocation().search
  return null
}

function open(entry = '/invite/tok') {
  return render(
    <ThemeProvider>
      <MemoryRouter useTransitions={false} initialEntries={['/datenschutz', entry]}>
        <App />
        <Path />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

const signIn = () => {
  session = SESSION as Session
  act(() => notify())
}
const acceptButton = () => screen.findByRole('button', { name: 'Annehmen' })
const error = (status: number, code?: string) => new ApiError('x', status, code, true)

describe('invite page (#873)', () => {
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
    vi.spyOn(foodly.invites, 'preview').mockResolvedValue(INVITE)
  })
  afterEach(() => vi.restoreAllMocks())

  it('shows who invites, to what and as what, and joins only on „Annehmen“', async () => {
    const accept = vi.spyOn(foodly.invites, 'accept').mockResolvedValue(ACCEPTED)
    open()
    expect(await screen.findByRole('heading', { level: 1, name: 'Ofengemüse vegan' })).toBeTruthy()
    expect(foodly.invites.preview).toHaveBeenCalledWith('tok')
    expect(screen.getByText('Anna lädt dich ein')).toBeTruthy()
    expect(screen.getByText('Du kannst das Rezept bearbeiten.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Nicht jetzt' }).getAttribute('href')).toBe('/')
    expect(screen.queryByText(/Einladungscode/)).toBeNull()
    expect(accept).not.toHaveBeenCalled()

    fireEvent.click(await acceptButton())
    await waitFor(() => expect(path).toBe('/recipes/3'))
    expect(accept).toHaveBeenCalledExactlyOnceWith('tok')
    expect(takeArrivalToast()).toBeNull()
  })

  it('names the viewer role', async () => {
    vi.mocked(foodly.invites.preview).mockResolvedValue({ ...INVITE, role: 'viewer', image: null })
    open()
    expect(await screen.findByText('Du kannst das Rezept ansehen.')).toBeTruthy()
  })

  it('opens the recipe with a toast for someone who is already in', async () => {
    vi.spyOn(foodly, 'me').mockResolvedValue({ id: 1, name: 'Ben', profilePicture: null } as User)
    vi.spyOn(foodly.invites, 'accept').mockResolvedValue({ ...ACCEPTED, changed: false })
    open()
    fireEvent.click(await acceptButton())
    await waitFor(() => expect(path).toBe('/recipes/3'))
    expect(await screen.findByText('Du hast schon Zugriff')).toBeTruthy()
  })

  it('sends one request for a double click', async () => {
    let answer!: (a: AcceptedInvite) => void
    const accept = vi.spyOn(foodly.invites, 'accept').mockReturnValue(new Promise((resolve) => (answer = resolve)))
    open()
    const button = await acceptButton()
    fireEvent.click(button)
    fireEvent.click(button)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(accept).toHaveBeenCalledTimes(1)
    await act(async () => answer(ACCEPTED))
  })

  it('stays where the user went while the answer was on its way', async () => {
    let answer!: (a: AcceptedInvite) => void
    vi.spyOn(foodly.invites, 'accept').mockReturnValue(new Promise((resolve) => (answer = resolve)))
    open()
    fireEvent.click(await acceptButton())
    fireEvent.click(screen.getByRole('link', { name: 'Nicht jetzt' }))
    await act(async () => answer(ACCEPTED))
    expect(path).not.toBe('/recipes/3')
  })

  it('locks „Annehmen“ without network and says so', async () => {
    const accept = vi.spyOn(foodly.invites, 'accept').mockResolvedValue(ACCEPTED)
    open()
    const button = await acceptButton()
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    act(() => void window.dispatchEvent(new Event('offline')))
    expect(button.getAttribute('aria-disabled')).toBe('true')
    const hint = screen.getByText('Annehmen geht nur mit Internetverbindung.')
    expect(button.getAttribute('aria-describedby')).toBe(hint.id)
    fireEvent.click(button)
    expect(accept).not.toHaveBeenCalled()
    onLine.mockReturnValue(true)
    act(() => void window.dispatchEvent(new Event('online')))
    expect(button.getAttribute('aria-disabled')).toBeNull()
  })

  it.each([
    [404, 'NOT_FOUND', 'Diese Einladung gibt es nicht.'],
    [410, 'LINK_GONE', 'Diese Einladung ist abgelaufen oder wurde zurückgezogen.'],
  ])('says what is wrong with the link on %i, without a retry', async (status, code, text) => {
    vi.mocked(foodly.invites.preview).mockRejectedValue(error(status, code))
    open()
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByRole('link', { name: 'Zur Startseite' }).getAttribute('href')).toBe('/')
  })

  it.each([
    [404, 'NOT_FOUND', 'Diese Einladung gibt es nicht.'],
    [410, 'LINK_GONE', 'Diese Einladung ist abgelaufen oder wurde zurückgezogen.'],
    [410, 'INVITE_USED_UP', 'Diese Einladung wurde schon eingelöst.'],
    [409, 'INVITE_ALREADY_USED', 'Du hast diese Einladung schon einmal genutzt. Bitte um einen neuen Link.'],
  ])('replaces the invite when accepting answers %i %s', async (status, code, text) => {
    vi.spyOn(foodly.invites, 'accept').mockRejectedValue(error(status, code))
    open()
    fireEvent.click(await acceptButton())
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Annehmen' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Zur Startseite' }))
  })

  it.each([
    [new NetworkError(new TypeError('x')), 'Annehmen hat nicht geklappt. Bitte versuch es noch einmal.'],
    [error(500), 'Annehmen hat nicht geklappt. Bitte versuch es noch einmal.'],
    [error(409, 'CONFLICT'), 'Dieses Rezept ist schon mit zu vielen Personen geteilt.'],
  ])('keeps the invite after a failure that may pass (%s)', async (failure, text) => {
    const accept = vi.spyOn(foodly.invites, 'accept').mockRejectedValueOnce(failure).mockResolvedValueOnce(ACCEPTED)
    open()
    fireEvent.click(await acceptButton())
    expect(await screen.findByText(text)).toBeTruthy()
    fireEvent.click(await acceptButton())
    await waitFor(() => expect(path).toBe('/recipes/3'))
    expect(accept).toHaveBeenCalledTimes(2)
  })

  it('offers a retry when the invite cannot be loaded', async () => {
    vi.mocked(foodly.invites.preview).mockRejectedValueOnce(new NetworkError(new TypeError('x')))
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Erneut versuchen' }))
    expect(await acceptButton()).toBeTruthy()
  })

  describe('signed out', () => {
    beforeEach(() => {
      session = null
    })

    it('offers both ways in, loads nothing that needs a session and mentions the invite code', async () => {
      const me = vi.spyOn(foodly, 'me')
      open()
      expect(await screen.findByRole('link', { name: 'Anmelden' })).toBeTruthy()
      expect(screen.getByRole('link', { name: 'Konto anlegen' })).toBeTruthy()
      expect(screen.getByText('Für ein neues Konto brauchst du einen Einladungscode.')).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Annehmen' })).toBeNull()
      expect(me).not.toHaveBeenCalled()
    })

    it.each([
      ['Anmelden', '/login'],
      ['Konto anlegen', '/register'],
    ])('comes back to the invite through „%s“ and does not accept by itself', async (name, page) => {
      const accept = vi.spyOn(foodly.invites, 'accept').mockResolvedValue(ACCEPTED)
      open()
      fireEvent.click(await screen.findByRole('link', { name }))
      expect(await screen.findByRole('heading', { level: 1, name })).toBeTruthy()
      expect(path).toBe(`${page}?next=%2Finvite%2Ftok`)
      signIn()
      await waitFor(() => expect(path).toBe('/invite/tok'))
      expect(await acceptButton()).toBeTruthy()
      expect(accept).not.toHaveBeenCalled()
    })

    it('turns to the signed-out view when the session ends while accepting', async () => {
      session = SESSION as Session
      vi.spyOn(foodly.invites, 'accept').mockImplementation(async () => {
        session = null
        vi.spyOn(foodly.auth, 'sessionEnd').mockReturnValue({ reason: 'expired', email: SESSION.email })
        notify()
        throw error(401)
      })
      open()
      fireEvent.click(await acceptButton())
      expect((await screen.findByRole('alert')).textContent).toBe(SESSION_EXPIRED)
      fireEvent.click(screen.getByRole('link', { name: 'Anmelden' }))
      expect(await screen.findByDisplayValue(SESSION.email)).toBeTruthy()
    })

    it('drops what the last person was told when someone else signs in', async () => {
      session = SESSION as Session
      vi.spyOn(foodly.invites, 'accept').mockRejectedValue(error(409, 'INVITE_ALREADY_USED'))
      open()
      fireEvent.click(await acceptButton())
      await screen.findByText(/schon einmal genutzt/)
      session = { ...SESSION, userId: 2 } as Session
      act(() => notify())
      expect(await acceptButton()).toBeTruthy()
    })
  })

  describe('to a category (#882)', () => {
    const CATEGORY: InvitePreview = { ...INVITE, kind: 'category', title: 'Sonntagsküche', image: null, recipeCount: 3 }
    const markStyle = () =>
      screen.getByRole('heading', { level: 1 }).closest('div.flex')?.querySelector('[data-cat]')?.getAttribute('style')
    const show = async (invite: InvitePreview) => {
      vi.mocked(foodly.invites.preview).mockResolvedValue(invite)
      const view = open()
      await screen.findByRole('heading', { level: 1, name: 'Sonntagsküche' })
      return view
    }

    it.each([
      ['editor', 'Du kannst Rezepte darin bearbeiten und hinzufügen.'],
      ['viewer', 'Du kannst Rezepte darin ansehen.'],
    ] as const)('shows name, number of recipes and what a(n) %s may do', async (role, text) => {
      await show({ ...CATEGORY, role })
      expect(screen.getByText('3 Rezepte')).toBeTruthy()
      expect(screen.getByText(text)).toBeTruthy()
    })

    it('shows its colour, or neutral grey as long as the backend sends none (#949)', async () => {
      const colored = await show({ ...CATEGORY, color: '#e11d48', colorLight: null, colorDark: null })
      const red = markStyle()
      colored.unmount()
      const grey = await show(CATEGORY)
      const neutral = markStyle()
      expect(neutral).not.toBe(red)
      grey.unmount()
      await show({ ...CATEGORY, color: '#808080' })
      expect(markStyle()).toBe(neutral)
    })

    it('opens the category, with a toast for someone who is already in', async () => {
      vi.spyOn(foodly, 'me').mockResolvedValue({ id: 1, name: 'Ben', profilePicture: null } as User)
      vi.spyOn(foodly.invites, 'accept').mockResolvedValue({ kind: 'category', id: 8, role: 'editor', changed: false })
      await show(CATEGORY)
      fireEvent.click(await acceptButton())
      await waitFor(() => expect(path).toBe('/categories/8'))
      expect(await screen.findByText('Du hast schon Zugriff')).toBeTruthy()
    })

    it.each([
      [404, 'NOT_FOUND', 'Diese Einladung gibt es nicht.'],
      [410, 'LINK_GONE', 'Diese Einladung ist abgelaufen oder wurde zurückgezogen.'],
      [410, 'INVITE_USED_UP', 'Diese Einladung wurde schon eingelöst.'],
      [409, 'INVITE_ALREADY_USED', 'Du hast diese Einladung schon einmal genutzt. Bitte um einen neuen Link.'],
      [409, 'CONFLICT', 'Diese Kategorie ist schon mit zu vielen Personen geteilt.'],
      [500, 'INTERNAL', 'Annehmen hat nicht geklappt. Bitte versuch es noch einmal.'],
    ])('explains %i %s', async (status, code, text) => {
      vi.spyOn(foodly.invites, 'accept').mockRejectedValue(error(status, code))
      await show(CATEGORY)
      fireEvent.click(await acceptButton())
      expect((await screen.findByRole('alert')).textContent).toContain(text)
    })
  })

  it('is noindex only while it is open', async () => {
    const { unmount } = open()
    await acceptButton()
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex')
    unmount()
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull()
  })
})
