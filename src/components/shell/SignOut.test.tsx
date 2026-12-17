// Abmelden from the profile page, end to end through the guard: logout request, cleared session,
// /login, and a fresh catalog for the next user.
import { act, fireEvent, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import { resetSessionEnd } from '../../api/auth'
import { Login } from '../../pages/Login'
import { jsonResponse, jwt, seedSession, storedSession } from '../../test/auth'
import { renderAuthRoutes } from '../../test/authRoutes'
import { Profile } from '../../pages/Profile'

vi.mock('./AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => (
    <>
      <Profile />
      {children}
    </>
  ),
}))
// useTheme needs a ThemeProvider, which the route tree doesn't have.
vi.mock('../ThemeMenu', () => ({ ThemeSegment: () => null }))

const kim = { id: 1, name: 'Kim', profilePicture: null }
const lee = { id: 2, name: 'Lee', profilePicture: null }

function spyCatalogs() {
  vi.spyOn(foodly, 'listTags').mockResolvedValue([])
  vi.spyOn(foodly, 'getUsers').mockResolvedValue([])
  vi.spyOn(foodly, 'listIngredients').mockResolvedValue([])
  vi.spyOn(foodly, 'listCategories').mockResolvedValue([])
  vi.spyOn(foodly, 'countMyRecipes').mockResolvedValue(3)
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
  return vi.spyOn(foodly, 'me').mockResolvedValueOnce(kim).mockResolvedValue(lee)
}

function spyFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const path = String(url)
    if (path.endsWith('/auth/logout')) return jsonResponse(204)
    if (path.endsWith('/auth/login')) return jsonResponse(200, { user: lee, accessToken: jwt(900), refreshToken: 'r2' })
    throw new Error(`unexpected fetch ${path}`)
  })
}

async function signOutAs(name: string) {
  await screen.findByRole('heading', { name })
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Abmelden' }))
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  resetSessionEnd()
})

describe('Abmelden', () => {
  it('sends the logout with the refresh token, clears the session and shows /login', async () => {
    seedSession({ refreshToken: 'r1' })
    spyCatalogs()
    const fetchSpy = spyFetch()
    renderAuthRoutes('/recipes/5')
    await signOutAs('Kim')

    expect(screen.getByTestId('location').textContent).toBe('login /login')
    expect(storedSession()).toBeNull()
    // The profile's foot also asks /health for the server version (#736).
    const [url, init] = fetchSpy.mock.calls.find(([u]) => !String(u).endsWith('/health'))!
    expect(String(url)).toMatch(/\/auth\/logout$/)
    expect(init?.method).toBe('POST')
    expect(init?.body).toBe(JSON.stringify({ refreshToken: 'r1' }))
  })

  it('shows the new name after signing in as someone else', async () => {
    seedSession()
    const me = spyCatalogs()
    spyFetch()
    renderAuthRoutes('/recipes/5', { login: <Login /> })
    await signOutAs('Kim')

    fireEvent.change(screen.getByLabelText('E-Mail'), { target: { value: 'lee@example.com' } })
    fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'password123' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Anmelden' }))
    })

    expect(await screen.findByRole('heading', { name: 'Lee' })).toBeTruthy()
    expect(me).toHaveBeenCalledTimes(2)
    expect(storedSession()?.userId).toBe(2)
  })
})
