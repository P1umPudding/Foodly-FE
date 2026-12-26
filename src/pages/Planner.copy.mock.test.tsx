// „Woche kopieren …“ (#670) inside the real app in mock mode. Today is a fixed Tuesday, 15.12.2026: the user's own plan
// has 7 entries in the week 14.–20.12., one of them an „Überlegung“; next week already holds one, on Mo 21.12., Abend.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'

let App: typeof import('../App').default
let foodly: typeof import('../api').foodly
let mockData: typeof import('../mocks').mockData

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 15, 9, 30))
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  const api = await import('../api')
  ;({ default: App } = await import('../App'))
  ;({ mockData } = await import('../mocks'))
  foodly = api.foodly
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
const copyWeek = async (choose?: (dialog: ReturnType<typeof within>) => Promise<void>) => {
  const more = await screen.findByRole('button', { name: 'Weitere Aktionen' }, { timeout: 3000 })
  // ⋯ waits for the week (and a group filter for the groups).
  await waitFor(() => expect((more as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 })
  fireEvent.keyDown(more, { key: 'Enter' })
  fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Woche kopieren …' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Woche kopieren' }))
  await choose?.(dialog)
  // Another plan here always has other slots, so its entries are assigned first.
  if (choose) fireEvent.click(dialog.getByRole('button', { name: 'Weiter' }))
  const copy = dialog.getByRole('button', { name: 'Kopieren' })
  await waitFor(() => expect(copy.hasAttribute('aria-disabled')).toBe(false), { timeout: 3000 })
  fireEvent.click(copy)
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

it('copies the own week into a group’s plan, by slot name, and shows that plan', { timeout: 15_000 }, async () => {
  // „snack“ matches the group's „Snack“; „Brunch“ has no counterpart there.
  const look = { icon: 'lucide:apple', color: '#e11d48' }
  const snack = await foodly.mealPlan.slots.create({ name: 'snack', ...look })
  const brunch = await foodly.mealPlan.slots.create({ name: 'Brunch', ...look })
  await foodly.mealPlan.create({ date: '2026-12-16', slotId: snack.id, text: 'Nüsse' })
  await foodly.mealPlan.create({ date: '2026-12-16', slotId: brunch.id, text: 'Waffeln' })
  await foodly.mealPlan.create({ date: '2026-12-17', slotId: brunch.id, text: 'Rührei' })
  const groupId = 1
  const before = mockData.mealPlan.filter((e) => e.groupId === groupId).map((e) => e.id)
  await renderPlanner('?plan=me')
  await copyWeek(async (dialog) => {
    const target = within(dialog.getAllByRole('group', { name: 'Zielplan' })[0])
    fireEvent.keyDown(target.getByRole('button', { name: 'Gruppe wählen' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'WG Küche' }))
    await dialog.findByText('2 Einträge ohne passenden Slot werden Überlegungen.')
  })
  await screen.findByText(/^\d+ Einträge kopiert/)

  const copies = mockData.mealPlan.filter((e) => e.groupId === groupId && !before.includes(e.id))
  const slotName = (id: number | null) => mockData.mealSlots.find((s) => s.id === id)?.name ?? null
  const placeOf = (text: string) => copies.filter((e) => e.text === text).map((e) => slotName(e.slotId))
  expect(placeOf('Nüsse')).toEqual(['Snack'])
  expect(placeOf('Reste')).toEqual(['Mittag'])
  expect(copies.filter((e) => e.slotId === null && e.text !== null).map((e) => e.text)).toEqual(['Waffeln', 'Rührei'])

  fireEvent.click(screen.getByRole('button', { name: 'Ansehen' }))
  // Both plans are shown; they share the row, named as in the own one.
  within(await cell('Mi 23.12., snack')).getByText('Nüsse')
  within(await cell('Mi 23.12., Überlegungen')).getByText('Waffeln')
})

it('skips and names recipes the target group can’t see', { timeout: 10_000 }, async () => {
  // Of the own week's entries, three are recipes that not everyone in the WG can see (1, 3 and 9).
  await renderPlanner('?plan=me')
  await copyWeek(async (dialog) => {
    const target = within(dialog.getAllByRole('group', { name: 'Zielplan' })[0])
    fireEvent.keyDown(target.getByRole('button', { name: 'Gruppe wählen' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'WG Küche' }))
  })
  await screen.findByText('4 Einträge kopiert, 3 übersprungen (für die Gruppe nicht sichtbar)')
  const copied = mockData.mealPlan.filter((e) => e.groupId === 1 && e.date >= '2026-12-21').map((e) => e.recipeId)
  for (const hidden of [1, 3, 9]) expect(copied).not.toContain(hidden)
})
