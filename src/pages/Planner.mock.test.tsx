// /planner inside the real app in mock mode (#664): the mock plan's entries are relative to today.
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'
import { formatDayLabel } from '../planner/dates'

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

it('shows the current week’s entries from the mock', { timeout: 10_000 }, async () => {
  setViewport(1200)
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/planner']}>
      <App />
    </MemoryRouter>,
  )
  await lazyPageLoaded()
  // Today's breakfast in the mock data: American Pancakes (recipe 9).
  const breakfast = await screen.findByRole(
    'group',
    { name: `${formatDayLabel(new Date())}, Frühstück` },
    { timeout: 3000 },
  )
  const link = await within(breakfast).findByRole('link', { name: 'American Pancakes' }, { timeout: 3000 })
  expect(link.getAttribute('href')).toBe('/recipes/9')
  // Not the mock's „Demo“ hint: nothing is stubbed in mock mode.
  expect(screen.queryByText(/nur in diesem Browser/)).toBeNull()
})
