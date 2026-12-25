// „Woche kopieren …“ (#670) inside the real app in mock mode. Today is a fixed Tuesday, 15.12.2026: the user's own plan
// has 7 entries in the week 14.–20.12., one of them an „Überlegung“; next week already holds one, on Mo 21.12., Abend.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'

let App: typeof import('../App').default
let mockData: typeof import('../mocks').mockData

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 15, 9, 30))
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  const api = await import('../api')
  ;({ default: App } = await import('../App'))
  ;({ mockData } = await import('../mocks'))
  await api.bootstrap()
  localStorage.clear()
  setViewport(1200)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const renderPlanner = async (search: string) => {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[`/planner${search}`]}>
      <App />
    </MemoryRouter>,
  )
  await lazyPageLoaded()
}

const cell = (name: string) => screen.findByRole('group', { name }, { timeout: 3000 })

// Radix opens the menu on keyDown, not on click.
const copyWeek = async () => {
  const more = await screen.findByRole('button', { name: 'Weitere Aktionen' }, { timeout: 3000 })
  // ⋯ waits for the week (and a group filter for the groups).
  await waitFor(() => expect((more as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 })
  fireEvent.keyDown(more, { key: 'Enter' })
  fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Woche kopieren …' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Woche kopieren' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Kopieren' }))
}

it(
  'copies the own plan’s week into next week, in addition, and leaves the source as it was',
  { timeout: 10_000 },
  async () => {
    await renderPlanner('?plan=me')
    await within(await cell('Mi 16.12., Mittag')).findByText('Reste')
    await copyWeek()

    await screen.findByText('7 Einträge kopiert')
    expect(screen.queryByRole('dialog')).toBeNull()
    // The source week is unchanged.
    expect(within(await cell('Mi 16.12., Mittag')).getAllByText('Reste')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Ansehen' }))
    const monday = await cell('Mo 21.12., Abend')
    await within(await cell('Mi 23.12., Mittag')).findByText('Reste')
    // Mo 21.12., Abend keeps its entry; the copy of Mo 14.12.'s dinner (both recipes) joins it.
    expect(within(monday).getAllByRole('link')).toHaveLength(2)
    within(await cell('Do 24.12., Abend')).getByText('Essen gehen')
    within(await cell('Do 24.12., Überlegungen')).getByRole('link')
  },
)

it('names what the group can’t see as skipped', { timeout: 10_000 }, async () => {
  // Recipe 2 (planned for WG Küche on Tuesday) is no longer shared with every member.
  const recipe = mockData.recipes.find((r) => r.id === 2)
  if (!recipe) throw new Error('recipe 2 missing in the mock')
  recipe.viewers = [2]
  recipe.viewerGroups = []
  await renderPlanner('?plan=1')
  await copyWeek()
  await screen.findByText('2 Einträge kopiert, 1 übersprungen (für die Gruppe nicht sichtbar)')
})
