// „Eintrag bearbeiten“ (#668) inside the real app in mock mode. The mock plan is relative to today, so today is a fixed
// Tuesday, 15.12.2026: „Reste“ is Wednesday's lunch, Friday's dinner is empty.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'

let App: typeof import('../App').default
let foodly: typeof import('../api').foodly

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 15, 9, 30))
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  const api = await import('../api')
  foodly = api.foodly
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  localStorage.clear()
  setViewport(1200)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const renderPlanner = async () => {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/planner']}>
      <App />
    </MemoryRouter>,
  )
  await lazyPageLoaded()
}

const cell = (name: string) => screen.findByRole('group', { name }, { timeout: 3000 })

const editReste = async () => {
  fireEvent.click(await within(await cell('Mi 16.12., Mittag')).findByRole('button', { name: 'Reste bearbeiten' }))
  return within(await screen.findByRole('dialog', { name: 'Eintrag bearbeiten' }))
}

it('moves an entry from Wednesday lunch to the end of Friday dinner', { timeout: 10_000 }, async () => {
  await foodly.mealPlan.create({ date: '2026-12-18', meal: 'dinner', text: 'Pizza' })
  await renderPlanner()
  const dialog = await editReste()
  fireEvent.click(dialog.getByRole('button', { name: 'Tag: Mi 16.12.' }))
  fireEvent.click(await screen.findByRole('button', { name: /^Fr 18\.12\./ }))
  fireEvent.click(dialog.getByRole('radio', { name: 'Abend' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const friday = await cell('Fr 18.12., Abend')
  await within(friday).findByText('Reste')
  const texts = [...friday.querySelectorAll('span.truncate')].map((s) => s.textContent)
  expect(texts).toEqual(['Pizza', 'Reste'])
  expect(within(await cell('Mi 16.12., Mittag')).queryByText('Reste')).toBeNull()
})

it('deletes an entry after asking and says so', { timeout: 10_000 }, async () => {
  await renderPlanner()
  const dialog = await editReste()
  fireEvent.click(dialog.getByRole('button', { name: 'Löschen' }))
  const confirm = within(await screen.findByRole('alertdialog', { name: 'Eintrag löschen?' }))
  fireEvent.click(confirm.getByRole('button', { name: 'Löschen' }))

  await screen.findByText('Eintrag gelöscht')
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(async () => expect(within(await cell('Mi 16.12., Mittag')).queryByText('Reste')).toBeNull())
})

it('reports an entry removed in the meantime and reloads', { timeout: 10_000 }, async () => {
  await renderPlanner()
  const dialog = await editReste()
  // Someone else deletes it while the dialog is open.
  await foodly.mealPlan.remove(4)
  fireEvent.change(dialog.getByRole('textbox', { name: 'Freitext' }), { target: { value: 'Reste vom Sonntag' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))

  await screen.findByText('Eintrag wurde inzwischen entfernt')
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(async () => expect(within(await cell('Mi 16.12., Mittag')).queryByText('Reste')).toBeNull())
})
