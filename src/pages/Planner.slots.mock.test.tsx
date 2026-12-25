// „Slots verwalten …“ (#848) inside the real app in mock mode: a change shows in the week, only in its own plan.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { lazyPageLoaded } from '../test/lazyRoutes'
import { setViewport } from '../test/viewport'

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

it('a group’s renamed slot shows in the week, the personal plan keeps its own', { timeout: 10_000 }, async () => {
  const group = mockData.mealSlots.find((s) => s.groupId !== null)!.groupId!
  render(
    <MemoryRouter useTransitions={false} initialEntries={[`/planner?plan=me,${group}`]}>
      <App />
    </MemoryRouter>,
  )
  await lazyPageLoaded()
  await screen.findByRole('group', { name: 'Mi 16.12., Abend' }, { timeout: 3000 })
  const more = screen.getByRole('button', { name: 'Weitere Aktionen' })
  await waitFor(() => expect((more as HTMLButtonElement).disabled).toBe(false))
  fireEvent.keyDown(more, { key: 'Enter' })
  fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Slots verwalten …' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Slots verwalten' }))
  // Several plans: the own one is preset.
  expect(dialog.getByRole('radio', { name: 'Ich' }).getAttribute('aria-checked')).toBe('true')
  const name = mockData.groups.find((g) => g.id === group)!.name
  const radio = dialog.queryByRole('radio', { name })
  if (radio) fireEvent.click(radio)
  else {
    fireEvent.keyDown(dialog.getByRole('button', { name: 'Gruppe wählen' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name }))
  }
  fireEvent.keyDown(await screen.findByRole('button', { name: 'Aktionen für „Abend“' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Bearbeiten' }))
  fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Abendbrot' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Fertig' }))
  await waitFor(() => expect(document.activeElement).toBe(more))
  await screen.findByRole('group', { name: 'Mi 16.12., Abendbrot' })
  screen.getByRole('group', { name: 'Mi 16.12., Abend' })
  expect(mockData.mealSlots.filter((s) => s.groupId === null).map((s) => s.name)).toEqual([
    'Frühstück',
    'Mittag',
    'Abend',
  ])
})
