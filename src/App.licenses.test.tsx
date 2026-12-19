import { render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { seedSession } from './test/auth'
import App from './App'
import appSource from './App.tsx?raw'

// #775: /lizenzen on the real routes, signed out and in, without any request and without a redirect (like #623).
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

function Path() {
  return <p data-testid="path">{useLocation().pathname}</p>
}

it.each([
  ['signed out', false],
  ['signed in', true],
])('renders %s, with no API call and no redirect', (_name, signedIn) => {
  if (signedIn) seedSession()
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/lizenzen']}>
      <App />
      <Path />
    </MemoryRouter>,
  )
  // Synchronously: not lazy, nothing to wait for.
  expect(screen.getByRole('heading', { level: 1, name: 'Über / Lizenzen' })).toBeTruthy()
  expect(screen.getByRole('heading', { level: 2, name: 'Lucide' })).toBeTruthy()
  expect(screen.getByTestId('path').textContent).toBe('/lizenzen')
  expect(fetchSpy).not.toHaveBeenCalled()
  expect(screen.getByRole('link', { name: 'Zurück' }).getAttribute('href')).toBe(signedIn ? '/profile' : '/login')
})

it('is not lazy: a static import, no dynamic one (reads offline once the app has loaded)', () => {
  expect(appSource).toMatch(/^import \{ Licenses \} from '\.\/pages\/Licenses'$/m)
  expect(appSource).not.toMatch(/import\(['"]\.\/pages\/Licenses['"]\)/)
})
