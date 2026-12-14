// The group page inside the real app in mock mode (#347, #481).
import { fireEvent, render, screen, within } from '@testing-library/react'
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
    'shows name, members and the recipes shared with everyone in the group (#481)',
    async () => {
      renderAt('/groups/1')
      await lazyPageLoaded()
      await screen.findByRole('heading', { level: 1, name: 'WG Küche' }, WAIT)
      screen.getByText(/^3 Mitglieder/)
      const members = await screen.findByRole('list', { name: 'Mitglieder' }, WAIT)
      await within(members).findByRole('button', { name: 'Jonas' }, WAIT)
      expect(
        within(members)
          .getAllByRole('button')
          .map((b) => b.getAttribute('aria-label')),
      ).toEqual(['Kolja', 'Mara', 'Jonas'])
      await screen.findByText('Saftiger Schokokuchen', {}, WAIT)
      screen.getByText('Gedeckter Apfelkuchen')
      screen.getByText('Asiatische Gemüsepfanne mit Reis')
      expect(screen.queryByText('Pfannkuchen')).toBeNull()
      await screen.findByText('3 Mitglieder · 3 Rezepte', {}, WAIT)
    },
    SLOW,
  )

  it(
    'lets the owner rename the group and delete it after confirming, then goes home (AC 3, AC 5)',
    async () => {
      renderAt('/groups/1')
      await lazyPageLoaded()
      await screen.findByRole('heading', { level: 1, name: 'WG Küche' }, WAIT)
      fireEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }))
      const dialog = await screen.findByRole('dialog', { name: 'Gruppe bearbeiten' }, WAIT)
      fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'WG' } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
      await screen.findByRole('heading', { level: 1, name: 'WG' }, WAIT)

      fireEvent.pointerDown(screen.getByRole('button', { name: 'Weitere Aktionen' }), { button: 0, ctrlKey: false })
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Löschen' }, WAIT))
      const confirm = await screen.findByRole('alertdialog', { name: 'Gruppe löschen?' }, WAIT)
      within(confirm).getByText('Rezepte, die du geteilt hast, bleiben geteilt.')
      fireEvent.click(within(confirm).getByRole('button', { name: 'Löschen' }))
      await screen.findByRole('heading', { level: 1, name: /Hallo/ }, WAIT)
    },
    SLOW,
  )

  it(
    'shows a member neither Bearbeiten nor Löschen',
    async () => {
      renderAt('/groups/2')
      await lazyPageLoaded()
      await screen.findByRole('heading', { level: 1, name: 'Familie' }, WAIT)
      expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull()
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
