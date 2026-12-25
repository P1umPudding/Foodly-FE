// „Eintrag bearbeiten“ (#668) inside the real app in mock mode. The mock plan is relative to today, so today is a fixed
// Tuesday, 15.12.2026: „Reste“ is Wednesday's lunch, Friday's dinner is empty.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { chooseSlot } from '../test/mealSlots'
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
  await foodly.mealPlan.create({ date: '2026-12-18', slotId: 3, text: 'Pizza' })
  await renderPlanner()
  const dialog = await editReste()
  fireEvent.click(dialog.getByRole('button', { name: 'Tag: Mi 16.12.' }))
  fireEvent.click(await screen.findByRole('button', { name: /^Fr 18\.12\./ }))
  await chooseSlot('Abend')
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const friday = await cell('Fr 18.12., Abend')
  await within(friday).findByText('Reste')
  const texts = [...friday.querySelectorAll('span.line-clamp-3')].map((s) => s.textContent)
  expect(texts).toEqual(['Pizza', 'Reste'])
  expect(within(await cell('Mi 16.12., Mittag')).queryByText('Reste')).toBeNull()
  // Still in the shown week: no toast.
  expect(screen.queryByText(/^Verschoben/)).toBeNull()
})

it('moves an „Überlegung“ to the end of a slot, and its row goes (#847)', { timeout: 10_000 }, async () => {
  // The mock's own one stands in the same week.
  const other = (await foodly.mealPlan.list({ from: '2026-12-14', to: '2026-12-20' })).filter((e) => e.slotId === null)
  for (const { id } of other) await foodly.mealPlan.remove(id)
  await foodly.mealPlan.create({ date: '2026-12-18', slotId: 3, text: 'Pizza' })
  await foodly.mealPlan.create({ date: '2026-12-18', slotId: null, text: 'Lasagne?' })
  await renderPlanner()
  fireEvent.click(
    await within(await cell('Fr 18.12., Überlegungen')).findByRole('button', { name: 'Lasagne? bearbeiten' }),
  )
  const dialog = within(await screen.findByRole('dialog', { name: 'Eintrag bearbeiten' }))
  await chooseSlot('Abend')
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))

  const friday = await cell('Fr 18.12., Abend')
  await within(friday).findByText('Lasagne?')
  expect([...friday.querySelectorAll('span.line-clamp-3')].map((s) => s.textContent)).toEqual(['Pizza', 'Lasagne?'])
  expect(screen.queryByRole('group', { name: /Überlegungen/ })).toBeNull()
})

it('says where an entry went when it leaves the shown week', { timeout: 10_000 }, async () => {
  await renderPlanner()
  const dialog = await editReste()
  fireEvent.click(dialog.getByRole('button', { name: 'Tag: Mi 16.12.' }))
  fireEvent.click(await screen.findByRole('button', { name: /^Mi 23\.12\./ }))
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))

  await screen.findByText('Verschoben: Mi 23.12., Mittag')
  await waitFor(async () => expect(within(await cell('Mi 16.12., Mittag')).queryByText('Reste')).toBeNull())
  // Its „⋯“ is gone with it: focus waits on the week, not on the page.
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Woche' })))
})

it('opens an entry with a tap on the phone', { timeout: 10_000 }, async () => {
  setViewport(390)
  await renderPlanner()
  fireEvent.click(await screen.findByRole('button', { name: 'Reste bearbeiten' }, { timeout: 3000 }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Eintrag bearbeiten' }))
  expect((dialog.getByRole('textbox', { name: 'Freitext' }) as HTMLInputElement).value).toBe('Reste')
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
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Woche' })))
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

it('returns focus to the entry’s „⋯“ when the dialog is cancelled', { timeout: 10_000 }, async () => {
  await renderPlanner()
  const more = await within(await cell('Mi 16.12., Mittag')).findByRole('button', { name: 'Reste bearbeiten' })
  more.focus()
  fireEvent.click(more)
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(more))
})
