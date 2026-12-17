import { render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { seedSession } from './test/auth'
import App from './App'
import appSource from './App.tsx?raw'

// #623: /datenschutz on the real routes, signed out and in, without any request and without a redirect.
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

function Path() {
  return <p data-testid="path">{useLocation().pathname}</p>
}

function renderAt(path: string | { pathname: string; state: unknown }) {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <App />
      <Path />
    </MemoryRouter>,
  )
}

it.each([
  ['signed out', false],
  ['signed in', true],
])('renders %s, with no API call and no redirect', (_name, signedIn) => {
  if (signedIn) seedSession()
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
  renderAt('/datenschutz')
  // Synchronously: not lazy, nothing to wait for.
  expect(screen.getByRole('heading', { level: 1, name: 'Datenschutz bei Foodly' })).toBeTruthy()
  expect(screen.getByText('Stand: Dezember 2026')).toBeTruthy()
  expect(screen.getByRole('heading', { level: 2, name: 'Deine Rechte' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'kolja.kempe@web.de' }).getAttribute('href')).toBe(
    'mailto:kolja.kempe@web.de',
  )
  // The final text: no draft notice.
  expect(screen.queryByText('Entwurf – Text folgt')).toBeNull()
  expect(screen.getByTestId('path').textContent).toBe('/datenschutz')
  expect(fetchSpy).not.toHaveBeenCalled()
  // Back without history: the profile when signed in, otherwise the login.
  expect(screen.getByRole('link', { name: 'Zurück' }).getAttribute('href')).toBe(signedIn ? '/profile' : '/login')
})

it('is not lazy: a static import, no dynamic one (reads offline once the app has loaded)', () => {
  expect(appSource).toMatch(/^import \{ Privacy \} from '\.\/pages\/Privacy'$/m)
  expect(appSource).not.toMatch(/import\(['"]\.\/pages\/Privacy['"]\)/)
})

it('leads back to the registration it came from', () => {
  renderAt({ pathname: '/datenschutz', state: { from: '/register' } })
  expect(screen.getByRole('link', { name: 'Zurück' }).getAttribute('href')).toBe('/register')
})
