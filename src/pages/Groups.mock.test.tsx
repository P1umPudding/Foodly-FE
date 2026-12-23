// The /groups overview inside the real app in mock mode (#495).
import { render, screen, waitFor, within } from '@testing-library/react'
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

describe('Groups (mock mode)', () => {
  it(
    'lists my groups by name with actions on my own only, under the current „Gruppen“ entry',
    async () => {
      setViewport(1200)
      renderAt('/groups')
      await lazyPageLoaded()
      const list = await screen.findByRole('list', { name: 'Meine Gruppen' }, WAIT)
      const links = within(list).getAllByRole('link')
      expect(links.map((a) => a.getAttribute('href'))).toEqual(['/groups/2', '/groups/1'])
      await waitFor(() => expect(links[0].textContent).toBe('Familie2 Mitglieder · von Mara'), WAIT)
      screen.getByRole('button', { name: 'Aktionen für „WG Küche“' })
      expect(screen.queryByRole('button', { name: 'Aktionen für „Familie“' })).toBeNull()
      const nav = screen.getByRole('navigation', { name: 'Hauptnavigation' })
      expect(within(nav).getByRole('link', { name: 'Gruppen' }).getAttribute('aria-current')).toBe('page')
    },
    SLOW,
  )

  it(
    'reaches the groups through Profil on the phone, which stays current there (#672)',
    async () => {
      setViewport(390)
      renderAt('/groups')
      await lazyPageLoaded()
      await screen.findByRole('list', { name: 'Meine Gruppen' }, WAIT)
      const nav = screen.getByRole('navigation', { name: 'Hauptnavigation' })
      const links = within(nav).getAllByRole('link')
      expect(links.map((a) => a.textContent).slice(0, 4)).toEqual(['Start', 'Rezepte', 'Planer', 'Einkauf'])
      expect(links[4]).toBe(within(nav).getByRole('link', { name: 'Profil' }))
      expect(links[4].getAttribute('aria-current')).toBe('location')
      expect(links).toHaveLength(5)
    },
    SLOW,
  )
})
