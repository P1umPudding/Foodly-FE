import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { TooltipProvider } from '@postxl/ui-components'
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import { jsonResponse, jwt } from '../test/auth'
import { renderAuthRoutes } from '../test/authRoutes'
import { Register } from './Register'

vi.mock('../components/shell/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const user = { id: 7, name: 'Kim', profilePicture: null }

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  document.title = ''
})

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const noteOf = (input: HTMLInputElement) => document.getElementById(input.getAttribute('aria-describedby') ?? '')
const reply = (respond: () => Response) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respond())

function fill(name: string, email: string, password: string, inviteCode = ' k7m2qx9pab', passwordRepeat = password) {
  fireEvent.change(field('Einladungscode'), { target: { value: inviteCode } })
  fireEvent.change(field('Name'), { target: { value: name } })
  fireEvent.change(field('E-Mail'), { target: { value: email } })
  fireEvent.change(field('Passwort'), { target: { value: password } })
  fireEvent.change(field('Passwort wiederholen'), { target: { value: passwordRepeat } })
}

async function submit() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Konto anlegen' }))
  })
}

describe('Register', () => {
  it('sets the page title and shows the password hint', () => {
    renderAuthRoutes('/register', { register: <Register /> })
    expect(document.title).toBe('Konto anlegen · Foodly')
    const hint = noteOf(field('Passwort'))
    expect(hint?.textContent).toBe('Mindestens 8 Zeichen')
    expect(hint?.className).not.toContain('text-destructive')
  })

  it('rejects a 7-character password at the field without a request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    renderAuthRoutes('/register', { register: <Register /> })
    fill('Kim', 'kim@example.com', '1234567')
    await submit()
    expect(fetchSpy).not.toHaveBeenCalled()
    const password = field('Passwort')
    expect(password.getAttribute('aria-invalid')).toBe('true')
    expect(noteOf(password)?.className).toContain('text-destructive')
    expect(screen.getAllByText('Mindestens 8 Zeichen')).toHaveLength(1)
    expect(document.activeElement).toBe(password)
  })

  it('does not check the password when focus moves to the show-password button', () => {
    renderAuthRoutes('/register', { register: <Register /> })
    const toggle = screen.getByRole('button', { name: 'Passwort anzeigen' })
    fireEvent.change(field('Passwort'), { target: { value: 'short' } })
    fireEvent.blur(field('Passwort'), { relatedTarget: toggle })
    expect(field('Passwort').getAttribute('aria-invalid')).toBeNull()
  })

  it('checks the password when tabbing on from the show-password button', () => {
    renderAuthRoutes('/register', { register: <Register /> })
    const toggle = screen.getByRole('button', { name: 'Passwort anzeigen' })
    fireEvent.change(field('Passwort'), { target: { value: 'short' } })
    fireEvent.blur(field('Passwort'), { relatedTarget: toggle })
    fireEvent.blur(toggle, { relatedTarget: screen.getByRole('button', { name: 'Konto anlegen' }) })
    expect(field('Passwort').getAttribute('aria-invalid')).toBe('true')
  })

  it('checks the password on leaving the field', () => {
    renderAuthRoutes('/register', { register: <Register /> })
    fireEvent.change(field('Passwort'), { target: { value: 'short' } })
    fireEvent.blur(field('Passwort'))
    expect(field('Passwort').getAttribute('aria-invalid')).toBe('true')
  })

  describe('password repetition (#578)', () => {
    it('sits below the password as a new-password field', () => {
      renderAuthRoutes('/register', { register: <Register /> })
      const repeat = field('Passwort wiederholen')
      expect(repeat.type).toBe('password')
      expect(repeat.getAttribute('autocomplete')).toBe('new-password')
      expect(field('Passwort').compareDocumentPosition(repeat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('rejects a different repetition at the field without a request', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      renderAuthRoutes('/register', { register: <Register /> })
      fill('Kim', 'kim@example.com', 'password123', ' k7m2qx9pab', 'password124')
      await submit()
      expect(fetchSpy).not.toHaveBeenCalled()
      const repeat = field('Passwort wiederholen')
      expect(repeat.getAttribute('aria-invalid')).toBe('true')
      expect(noteOf(repeat)?.textContent).toBe('Die Passwörter stimmen nicht überein.')
      expect(field('Passwort').getAttribute('aria-invalid')).toBeNull()
      expect(document.activeElement).toBe(repeat)
    })

    it('requires the repetition', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      renderAuthRoutes('/register', { register: <Register /> })
      fill('Kim', 'kim@example.com', 'password123', ' k7m2qx9pab', '')
      await submit()
      expect(fetchSpy).not.toHaveBeenCalled()
      const repeat = field('Passwort wiederholen')
      expect(repeat.getAttribute('aria-invalid')).toBe('true')
      expect(noteOf(repeat)?.textContent).toBe('Bitte wiederhole dein Passwort.')
      expect(field('Passwort').getAttribute('aria-invalid')).toBeNull()
      expect(document.activeElement).toBe(repeat)
    })

    it('shows the mismatch on leaving the repetition and clears it once the password matches', () => {
      renderAuthRoutes('/register', { register: <Register /> })
      fireEvent.change(field('Passwort'), { target: { value: 'password12' } })
      fireEvent.change(field('Passwort wiederholen'), { target: { value: 'password123' } })
      fireEvent.blur(field('Passwort wiederholen'))
      expect(noteOf(field('Passwort wiederholen'))?.textContent).toBe('Die Passwörter stimmen nicht überein.')

      fireEvent.change(field('Passwort'), { target: { value: 'password123' } })
      fireEvent.blur(field('Passwort'))
      expect(field('Passwort wiederholen').getAttribute('aria-invalid')).toBeNull()
    })

    it('does not check an untouched repetition on leaving it', () => {
      renderAuthRoutes('/register', { register: <Register /> })
      fireEvent.blur(field('Passwort wiederholen'))
      expect(field('Passwort wiederholen').getAttribute('aria-invalid')).toBeNull()
    })

    it('shows and hides both fields with the one show-password button', () => {
      renderAuthRoutes('/register', { register: <Register /> })
      expect(screen.getAllByRole('button', { name: 'Passwort anzeigen' })).toHaveLength(1)
      expect(screen.getByRole('button', { name: 'Passwort anzeigen' }).getAttribute('aria-controls')).toBe(
        'register-password register-password-repeat',
      )
      fireEvent.click(screen.getByRole('button', { name: 'Passwort anzeigen' }))
      expect(field('Passwort').type).toBe('text')
      expect(field('Passwort wiederholen').type).toBe('text')
      fireEvent.click(screen.getByRole('button', { name: 'Passwort verbergen' }))
      expect(field('Passwort').type).toBe('password')
      expect(field('Passwort wiederholen').type).toBe('password')
    })
  })

  it('on 409 points to the e-mail field with a sign-in link carrying the e-mail', async () => {
    reply(() => jsonResponse(409, { error: { code: 'CONFLICT', message: 'Email taken' } }))
    renderAuthRoutes('/register?next=%2Frecipes%2F5', { register: <Register /> })
    fill('Kim', 'kim@example.com', 'password123')
    await submit()
    const email = field('E-Mail')
    expect(email.getAttribute('aria-invalid')).toBe('true')
    const note = noteOf(email)
    expect(note?.textContent).toBe('Diese E-Mail ist schon registriert. Anmelden')
    expect(note?.querySelector('a')?.getAttribute('href')).toBe('/login?email=kim%40example.com&next=%2Frecipes%2F5')
    expect(note?.querySelector('a')?.className.split(/\s+/)).toContain('touch:py-[11px]')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.activeElement).toBe(email)
  })

  it('on 422 without a backend message shows the generic text', async () => {
    reply(() => jsonResponse(422, { error: {} }))
    renderAuthRoutes('/register', { register: <Register /> })
    fill('Kim', 'kim@example.com', 'password123')
    await submit()
    expect(screen.getByRole('alert').textContent).toBe('Registrieren hat nicht geklappt. Bitte versuch es noch einmal.')
  })

  it('on 201 signs in and goes to next', async () => {
    vi.spyOn(foodly, 'me').mockResolvedValue(user)
    vi.spyOn(foodly, 'listTags').mockResolvedValue([])
    vi.spyOn(foodly, 'getUsers').mockResolvedValue([])
    vi.spyOn(foodly, 'listIngredients').mockResolvedValue([])
    vi.spyOn(foodly, 'listCategories').mockResolvedValue([])
    const fetchSpy = reply(() => jsonResponse(201, { user, accessToken: jwt(900), refreshToken: 'r1' }))
    renderAuthRoutes('/register?next=%2Frecipes%2F5', { register: <Register /> })
    fill(' Kim ', 'kim@example.com', 'password123')
    await submit()
    expect(await screen.findByText('app /recipes/5')).toBeTruthy()
    expect(fetchSpy.mock.calls[0][1]?.body).toBe(
      JSON.stringify({ name: 'Kim', email: 'kim@example.com', password: 'password123', inviteCode: 'K7M2QX9PAB' }),
    )
    expect(foodly.auth.session()).toEqual({ userId: 7 })
  })

  it.each([
    [422, 'Name must not be empty', 'Name must not be empty'],
    [429, 'slow down', 'Zu viele Versuche. Bitte warte kurz und versuch es dann noch einmal.'],
    [500, 'boom', 'Registrieren hat nicht geklappt. Bitte versuch es noch einmal.'],
  ])('on %i shows an alert', async (status, message, text) => {
    reply(() => jsonResponse(status, { error: { code: 'X', message } }))
    renderAuthRoutes('/register', { register: <Register /> })
    fill('Kim', 'kim@example.com', 'password123')
    await submit()
    expect(screen.getByRole('alert').textContent).toBe(text)
  })

  describe('invite code', () => {
    it('sits above the name with the hint and gets the focus', () => {
      renderAuthRoutes('/register', { register: <Register /> })
      const code = field('Einladungscode')
      const inputs = screen.getAllByRole('textbox')
      expect(inputs.indexOf(code)).toBeLessThan(inputs.indexOf(field('Name')))
      expect(noteOf(code)?.textContent).toBe('Foodly ist noch geschlossen. Den Code bekommst du von uns.')
      expect(document.activeElement).toBe(code)
    })

    it('is required: without it no request and the field shows the error', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      renderAuthRoutes('/register', { register: <Register /> })
      fill('Kim', 'kim@example.com', 'password123', '   ')
      await submit()
      expect(fetchSpy).not.toHaveBeenCalled()
      const code = field('Einladungscode')
      expect(code.getAttribute('aria-invalid')).toBe('true')
      expect(noteOf(code)?.textContent).toBe('Bitte gib deinen Einladungscode ein.')
      expect(document.activeElement).toBe(code)
    })

    it('is prefilled in capitals from ?code= and the name gets the focus', () => {
      renderAuthRoutes('/register?code=abc12', { register: <Register /> })
      expect(field('Einladungscode').value).toBe('ABC12')
      expect(document.activeElement).toBe(field('Name'))
    })

    // #502: the code must not stay in the URL (browser history), but survives a reload of the tab.
    function renderRegisterAt(path: string) {
      const Url = () => {
        const { pathname, search } = useLocation()
        return (
          <p data-testid="url" data-navigation={useNavigationType()}>
            {pathname + search}
          </p>
        )
      }
      return render(
        <TooltipProvider>
          <MemoryRouter useTransitions={false} initialEntries={[path]}>
            <Routes>
              <Route
                path="/register"
                element={
                  <>
                    <Register />
                    <Url />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </TooltipProvider>,
      )
    }

    it('takes the code out of the URL, keeping next', () => {
      renderRegisterAt('/register?code=abc12&next=%2Frecipes%2F5')
      expect(field('Einladungscode').value).toBe('ABC12')
      expect(screen.getByTestId('url').textContent).toBe('/register?next=%2Frecipes%2F5')
    })

    it('shows the URL as /register after a link with only the code', () => {
      renderRegisterAt('/register?code=abc12')
      expect(screen.getByTestId('url').textContent).toBe('/register')
      // Replaced, not pushed: Back must not lead to the URL with the code.
      expect(screen.getByTestId('url').dataset.navigation).toBe('REPLACE')
    })

    it('still has the code after a reload without it in the URL', () => {
      renderRegisterAt('/register?code=abc12').unmount()
      renderRegisterAt('/register')
      expect(field('Einladungscode').value).toBe('ABC12')
    })

    it('shows the code in capitals without autocorrect, keeping what was typed', () => {
      renderAuthRoutes('/register', { register: <Register /> })
      const code = field('Einladungscode')
      fireEvent.change(code, { target: { value: 'k7m2' } })
      expect(code.value).toBe('k7m2')
      expect(code.className.split(/\s+/)).toContain('uppercase')
      expect(code.getAttribute('autocapitalize')).toBe('characters')
      expect(code.getAttribute('autocorrect')).toBe('off')
      expect(code.getAttribute('spellcheck')).toBe('false')
    })

    it('keeps next next to a prefilled code', async () => {
      vi.spyOn(foodly, 'me').mockResolvedValue(user)
      vi.spyOn(foodly, 'listTags').mockResolvedValue([])
      vi.spyOn(foodly, 'getUsers').mockResolvedValue([])
      vi.spyOn(foodly, 'listIngredients').mockResolvedValue([])
      vi.spyOn(foodly, 'listCategories').mockResolvedValue([])
      const fetchSpy = reply(() => jsonResponse(201, { user, accessToken: jwt(900), refreshToken: 'r1' }))
      renderAuthRoutes('/register?code=abc23&next=%2Frecipes%2F5', { register: <Register /> })
      fireEvent.change(field('Name'), { target: { value: 'Kim' } })
      fireEvent.change(field('E-Mail'), { target: { value: 'kim@example.com' } })
      fireEvent.change(field('Passwort'), { target: { value: 'password123' } })
      fireEvent.change(field('Passwort wiederholen'), { target: { value: 'password123' } })
      await submit()
      expect(await screen.findByText('app /recipes/5')).toBeTruthy()
      expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)).inviteCode).toBe('ABC23')
    })

    it('on 403 INVITE_INVALID marks the code field and focuses it', async () => {
      reply(() => jsonResponse(403, { error: { code: 'INVITE_INVALID', message: 'invite code is missing' } }))
      renderAuthRoutes('/register', { register: <Register /> })
      fill('Kim', 'kim@example.com', 'password123')
      await submit()
      const code = field('Einladungscode')
      expect(code.getAttribute('aria-invalid')).toBe('true')
      expect(noteOf(code)?.textContent).toBe('Dieser Code ist ungültig oder schon benutzt.')
      expect(screen.queryByRole('alert')).toBeNull()
      expect(document.activeElement).toBe(code)

      fireEvent.change(code, { target: { value: 'OTHER2CODE' } })
      expect(code.getAttribute('aria-invalid')).toBeNull()
    })

    it('on 403 REGISTRATION_CLOSED shows the notice above the form', async () => {
      reply(() => jsonResponse(403, { error: { code: 'REGISTRATION_CLOSED', message: 'registration is closed' } }))
      renderAuthRoutes('/register', { register: <Register /> })
      fill('Kim', 'kim@example.com', 'password123')
      await submit()
      const alert = screen.getByRole('alert')
      expect(alert.textContent).toBe('Registrieren ist gerade nicht möglich.')
      expect(alert.compareDocumentPosition(field('Einladungscode')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('branches on the error code, not the message', async () => {
      reply(() => jsonResponse(403, { error: { code: 'FORBIDDEN', message: 'Dieser Code ist ungültig' } }))
      renderAuthRoutes('/register', { register: <Register /> })
      fill('Kim', 'kim@example.com', 'password123')
      await submit()
      expect(field('Einladungscode').getAttribute('aria-invalid')).toBeNull()
      expect(screen.getByRole('alert').textContent).toBe(
        'Registrieren hat nicht geklappt. Bitte versuch es noch einmal.',
      )
    })
  })

  it('links to /login and keeps next', () => {
    renderAuthRoutes('/register?next=%2Frecipes%2F5', { register: <Register /> })
    expect(screen.getByRole('link', { name: 'Anmelden' }).getAttribute('href')).toBe('/login?next=%2Frecipes%2F5')
  })

  // #307: the switch link gets 40 px on touch (18 px line height + 2 × 11 px).
  it('gives the switch link a 40 px tap area on touch only', () => {
    renderAuthRoutes('/register', { register: <Register /> })
    const link = screen.getByRole('link', { name: 'Anmelden' }).className.split(/\s+/)
    expect(link).toEqual(expect.arrayContaining(['touch:inline-block', 'touch:py-[11px]', 'touch:-my-[11px]']))
    expect(link).not.toContain('py-[11px]')
  })
})

describe('Register and the Datenschutz page (#623)', () => {
  it('says the Datenschutzhinweise apply, with a link, and asks for no consent', () => {
    renderAuthRoutes('/register', { register: <Register /> })
    const link = screen.getByRole('link', { name: 'Datenschutzhinweise' })
    expect(link.getAttribute('href')).toBe('/datenschutz')
    expect(link.closest('p')?.textContent).toBe('Mit der Registrierung gelten die Datenschutzhinweise.')
    // Below the button, inside the form.
    expect(screen.getByRole('button', { name: 'Konto anlegen' }).nextElementSibling).toBe(link.closest('p'))
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('keeps name and e-mail for the way there and back, never the password', () => {
    const { unmount } = renderAuthRoutes('/register', { register: <Register /> })
    fill('Kim', 'kim@example.com', 'password123')
    unmount()
    renderAuthRoutes('/register', { register: <Register /> })
    expect(field('Name').value).toBe('Kim')
    expect(field('E-Mail').value).toBe('kim@example.com')
    expect(field('Passwort').value).toBe('')
    expect(sessionStorage.getItem('foodly.register.draft')).not.toContain('password123')
  })

  it('forgets them after signing up', async () => {
    vi.spyOn(foodly, 'me').mockResolvedValue(user)
    vi.spyOn(foodly, 'listTags').mockResolvedValue([])
    vi.spyOn(foodly, 'getUsers').mockResolvedValue([])
    vi.spyOn(foodly, 'listIngredients').mockResolvedValue([])
    vi.spyOn(foodly, 'listCategories').mockResolvedValue([])
    reply(() => jsonResponse(201, { user, accessToken: jwt(900), refreshToken: 'r1' }))
    renderAuthRoutes('/register', { register: <Register /> })
    fill('Kim', 'kim@example.com', 'password123')
    await submit()
    expect(await screen.findByTestId('location')).toBeTruthy()
    expect(sessionStorage.getItem('foodly.register.draft')).toBeNull()
  })
})
