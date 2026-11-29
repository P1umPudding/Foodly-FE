// The group placeholder page inside the real app in mock mode (#347 AC3).
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'

// Mock mode is decided when src/api loads, so the app is imported fresh with VITE_MOCK=1.
let App: typeof import('../App').default

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  const api = await import('../api')
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  setViewport(1200)
  localStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const SLOW = 10_000
const WAIT = { timeout: 3000 }

function renderAt(path: string) {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('Group page (mock mode)', () => {
  it(
    'shows the name, the members (owner first) and the recipes placeholder',
    async () => {
      renderAt('/groups/1')
      await lazyPageLoaded()
      await screen.findByRole('heading', { level: 1, name: 'WG Küche' }, WAIT)
      const members = await screen.findByRole('list', { name: 'Mitglieder' }, WAIT)
      await within(members).findByText('Jonas', {}, WAIT)
      const rows = within(members).getAllByRole('listitem')
      expect(rows.map((r) => r.textContent)).toEqual(['KoljaGründer:in', 'Mara', 'Jonas'])
      screen.getByText('Rezepte der Gruppe folgen')
    },
    SLOW,
  )

  it.each(['/groups/999', '/groups/3', '/groups/abc'])(
    'renders NotFound for %s (unknown, not mine, not a number)',
    async (path) => {
      renderAt(path)
      await lazyPageLoaded()
      await screen.findByRole('heading', { level: 1, name: 'Seite nicht gefunden' }, WAIT)
    },
    SLOW,
  )
})
