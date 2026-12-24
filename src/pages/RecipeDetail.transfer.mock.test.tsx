// „Zum Besitzer machen“ (#553) inside the real app in mock mode: the owner hands a recipe to its editor.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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

const WAIT = { timeout: 3000 }

it(
  'hands recipe 1 to Mara: afterwards I am an editor, without „Zum Besitzer machen“, and the head says „von Mara“',
  { timeout: 15_000 },
  async () => {
    render(
      <MemoryRouter useTransitions={false} initialEntries={['/recipes/1']}>
        <App />
      </MemoryRouter>,
    )
    await lazyPageLoaded()
    fireEvent.click(await screen.findByRole('button', { name: 'Teilen' }, WAIT))
    const dialog = await screen.findByRole('dialog', { name: 'Rezept teilen' }, WAIT)
    fireEvent.keyDown(await within(dialog).findByRole('combobox', { name: 'Rolle von Mara' }, WAIT), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('option', { name: 'Zum Besitzer machen' }))
    const confirm = await screen.findByRole('alertdialog')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    screen.getByRole('dialog', { name: 'Rezept teilen' })

    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Rolle von Mara' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('option', { name: 'Zum Besitzer machen' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Zum Besitzer machen' }))

    await screen.findByText('Mara ist jetzt Besitzer', {}, WAIT)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)
    await screen.findByText('von Mara', {}, WAIT)
    fireEvent.click(screen.getByRole('button', { name: 'Teilen' }))
    const again = await screen.findByRole('dialog', { name: 'Rezept teilen' }, WAIT)
    await within(again).findByText('(du)', {}, WAIT)
    expect(within(again).queryByRole('combobox', { name: 'Rolle von Kolja' })).toBeNull()
  },
)
