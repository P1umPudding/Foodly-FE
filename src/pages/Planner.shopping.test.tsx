// „Einkaufsliste erstellen“ in the planner's week (#862): what is preset, which list it becomes, and that a list exists
// only once its items are sent, and only once.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useParams } from 'react-router'
import { Toaster, TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../api'
import { mealSlots } from '../test/mealSlots'
import type { MealPlanEntry, Recipe, ShoppingList } from '../api/protocol'
import { forgetCreateDoubts } from '../shopping/createOnce'
import { toSummary } from '../shopping/lists'
import { forgetDoubts } from '../shopping/sendItems'
import { setCoarsePointer, setViewport } from '../test/viewport'
import { Planner } from './Planner'

vi.mock('../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
  useIngredients: () => ({ byId: {}, list: [], status: 'ready', retry: () => {} }),
}))
const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../hooks/useOffline', async (original) => ({
  ...(await original<typeof import('../hooks/useOffline')>()),
  useOffline: () => network.offline,
}))

const suppe = {
  id: 5,
  name: 'Suppe',
  owner: 1,
  editors: [],
  viewers: [],
  tags: [],
  sizeNumber: 4,
  sections: [
    {
      steps: [],
      ingredients: [{ id: 1, amount: '3', amountPrefix: null, unit: null, text: 'Möhren', ingredient: null }],
    },
  ],
} as unknown as Recipe
const planned = (id: number, groupId: number | null): MealPlanEntry => ({
  id,
  groupId,
  date: '2026-12-17',
  slotId: 3,
  meal: 'dinner',
  position: 0,
  servings: null,
  text: null,
  createdBy: 1,
  recipe: { id: 5, name: 'Suppe', mainImage: null },
})
const list = (id: number, name: string, groupId: number | null = null): ShoppingList => ({
  id,
  name,
  groupId,
  version: 1,
  createdBy: 1,
  updatedAt: '',
  items: [],
})

let server: ShoppingList[]
const create = () => vi.mocked(foodly.shopping.create)
function ListStub() {
  return <p>Liste {useParams().id}</p>
}
async function renderPage(path = '/planner') {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <TooltipProvider>
        <Routes>
          <Route path="/planner" element={<Planner />} />
          <Route path="/shopping/:id" element={<ListStub />} />
        </Routes>
        <Toaster />
      </TooltipProvider>
    </MemoryRouter>,
  )
  const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Einkaufsliste erstellen' })
  await waitFor(() => expect(button.disabled).toBe(false))
  return button
}
async function open(path?: string) {
  const button = await renderPage(path)
  fireEvent.click(button)
  const dialog = within(await screen.findByRole('dialog', { name: 'Zutaten aus dem Plan' }))
  await dialog.findByRole('textbox', { name: /Neue Liste|Name der neuen Liste/ })
  return { button, dialog }
}
type Dialog = Awaited<ReturnType<typeof open>>['dialog']
const nameField = (d: Dialog) => d.getByRole<HTMLInputElement>('textbox', { name: /Neue Liste|Name der neuen Liste/ })
const range = (d: Dialog) => ['Von', 'Bis'].map((label) => (d.getByLabelText(label) as HTMLInputElement).value)
const plan = (d: Dialog, name: string) => d.getByRole('radio', { name }).getAttribute('aria-checked')
const preview = async (d: Dialog) => {
  fireEvent.click(d.getByRole('button', { name: 'Weiter' }))
  return d.findByRole('button', { name: '1 Artikel hinzufügen' })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 16, 9, 30))
  localStorage.clear()
  forgetDoubts()
  forgetCreateDoubts()
  network.offline = false
  setViewport(1200)
  setCoarsePointer(false)
  server = []
  vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([planned(1, null), planned(2, 4)])
  vi.spyOn(foodly.mealPlan.slots, 'list').mockResolvedValue(mealSlots)
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([{ id: 4, name: 'WG', owner: 1, members: [2] }])
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue(suppe)
  vi.spyOn(foodly.shopping, 'lists').mockImplementation(async () => server.map(toSummary))
  vi.spyOn(foodly.shopping, 'getLive').mockImplementation(async (id) => server.find((l) => l.id === id)!)
  vi.spyOn(foodly.shopping, 'create').mockImplementation(async ({ name, groupId }) => {
    const created = list(20 + server.length, name, groupId ?? null)
    server.push(created)
    return created
  })
  vi.spyOn(foodly.shopping, 'addItems').mockImplementation(async (id) => ({
    ...server.find((l) => l.id === id)!,
    version: 2,
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Planner · Einkaufsliste erstellen', () => {
  it('starts this week today, for oneself, and creates the list with the items, not before', async () => {
    const { dialog } = await open()
    expect(range(dialog)).toEqual(['2026-12-16', '2026-12-20'])
    expect(plan(dialog, 'Ich')).toBe('true')
    expect(nameField(dialog).value).toBe('Einkauf 16.12. – 20.12.')
    dialog.getByText('Sie wird für dich angelegt.')
    // The name follows the period until one is typed.
    fireEvent.change(dialog.getByLabelText('Bis'), { target: { value: '2026-12-18' } })
    expect(nameField(dialog).value).toBe('Einkauf 16.12. – 18.12.')

    const add = await preview(dialog)
    expect(create()).not.toHaveBeenCalled()
    fireEvent.click(add)
    await screen.findByText('1 Artikel hinzugefügt')
    expect(create()).toHaveBeenCalledWith({ name: 'Einkauf 16.12. – 18.12.' })
    // Still in the planner; the toast leads to the list.
    screen.getByTestId('week-grid')
    fireEvent.click(screen.getByRole('button', { name: 'Ansehen' }))
    await screen.findByText('Liste 20')
  })

  it('takes another week from Monday to Sunday, and a group’s plan makes a group’s list', async () => {
    const { dialog } = await open('/planner?date=2026-12-23&plan=4')
    expect(range(dialog)).toEqual(['2026-12-21', '2026-12-27'])
    expect(plan(dialog, 'WG')).toBe('true')
    dialog.getByText('Sie gehört der Gruppe „WG“.')
    fireEvent.change(nameField(dialog), { target: { value: ' Großeinkauf ' } })
    fireEvent.click(await preview(dialog))
    await screen.findByText('1 Artikel hinzugefügt')
    expect(create()).toHaveBeenCalledWith({ name: 'Großeinkauf', groupId: 4 })
  })

  it('takes the own plan for the filter „Ich“', async () => {
    const { dialog } = await open('/planner?plan=me')
    expect(plan(dialog, 'Ich')).toBe('true')
  })

  it('creates nothing when cancelled at either step, and gives the focus back', async () => {
    const { button, dialog } = await open()
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(button))

    fireEvent.click(button)
    const again = within(await screen.findByRole('dialog'))
    await preview(again)
    fireEvent.click(again.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(create()).not.toHaveBeenCalled()
  })

  it('puts the items on an existing list instead', async () => {
    server = [list(7, 'Baumarkt', 4), list(8, 'Woche')]
    const { dialog } = await open()
    const select = dialog.getByRole('combobox', { name: 'Liste' })
    expect(select.textContent).toBe('Neue Liste')
    fireEvent.keyDown(select, { key: 'Enter' })
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Baumarkt · WG' }), { key: 'Enter' })
    expect(dialog.queryByRole('textbox', { name: 'Name der neuen Liste' })).toBeNull()
    fireEvent.click(await preview(dialog))
    await screen.findByText('1 Artikel hinzugefügt')
    expect(foodly.shopping.addItems).toHaveBeenCalledWith(7, [expect.objectContaining({ name: 'Möhren' })])
    expect(create()).not.toHaveBeenCalled()
  })

  it('finds the list again when creating it broke off without an answer', async () => {
    const { dialog } = await open()
    create().mockImplementationOnce(async ({ name }) => {
      server.push(list(20, name))
      throw new ApiError('Gateway', 504, 'HTTP')
    })
    const add = await preview(dialog)
    fireEvent.click(add)
    await dialog.findByRole('alert')
    expect(foodly.shopping.addItems).not.toHaveBeenCalled()
    // The next try is about this very list.
    expect(nameField(dialog).disabled).toBe(true)
    fireEvent.click(add)
    await screen.findByText('1 Artikel hinzugefügt')
    expect(create()).toHaveBeenCalledTimes(1)
    expect(foodly.shopping.addItems).toHaveBeenCalledWith(20, expect.anything())
  })

  it('remembers that doubt when the dialog was closed in between', async () => {
    const { button, dialog } = await open()
    create().mockImplementationOnce(async ({ name }) => {
      server.push(list(20, name))
      throw new ApiError('Gateway', 504, 'HTTP')
    })
    fireEvent.click(await preview(dialog))
    await dialog.findByRole('alert')
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(button)
    const again = within(await screen.findByRole('dialog'))
    await again.findByRole('combobox', { name: 'Liste' })
    fireEvent.click(await preview(again))
    await screen.findByText('1 Artikel hinzugefügt')
    expect(server).toHaveLength(1)
  })

  const cancel = async (d: Dialog) => {
    fireEvent.click(d.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  const reopen = async (button: HTMLElement) => {
    fireEvent.click(button)
    const dialog = within(await screen.findByRole('dialog'))
    await dialog.findByRole('combobox', { name: 'Liste' })
    return dialog
  }

  it('takes the created list again when its items broke off and the dialog was closed', async () => {
    const { button, dialog } = await open()
    vi.mocked(foodly.shopping.addItems).mockImplementationOnce(async (id) => {
      server = server.map((l) => (l.id === id ? { ...l, version: 2 } : l))
      throw new ApiError('Gateway', 504, 'HTTP')
    })
    fireEvent.click(await preview(dialog))
    await dialog.findByRole('alert')
    await cancel(dialog)

    const again = await reopen(button)
    fireEvent.click(await preview(again))
    // The items may be there already: the person decides, nothing is sent again by itself.
    await again.findByRole('button', { name: 'Trotzdem hinzufügen' })
    expect(foodly.shopping.addItems).toHaveBeenCalledTimes(1)
    expect(create()).toHaveBeenCalledTimes(1)
  })

  it('creates another list of the same name once the first has its items', async () => {
    const { button, dialog } = await open()
    fireEvent.click(await preview(dialog))
    await screen.findByText('1 Artikel hinzugefügt')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(await preview(await reopen(button)))
    await waitFor(() => expect(create()).toHaveBeenCalledTimes(2))
  })

  it('creates the list asked for when another new one is chosen after the first got no items', async () => {
    const { dialog } = await open()
    vi.mocked(foodly.shopping.getLive).mockRejectedValueOnce(new ApiError('Gateway', 504, 'HTTP'))
    const add = await preview(dialog)
    fireEvent.click(add)
    await dialog.findByRole('alert')
    const select = dialog.getByRole('combobox', { name: 'Liste' })
    fireEvent.keyDown(select, { key: 'Enter' })
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Neue Liste' }), { key: 'Enter' })
    fireEvent.change(nameField(dialog), { target: { value: 'Andere' } })
    fireEvent.click(add)
    await screen.findByText('1 Artikel hinzugefügt')
    expect(create()).toHaveBeenLastCalledWith({ name: 'Andere' })
    expect(foodly.shopping.addItems).toHaveBeenCalledWith(21, expect.anything())
  })

  it('keeps period and plan while it is open whether the list exists, and creates it if it does not', async () => {
    const { dialog } = await open()
    create().mockRejectedValueOnce(new ApiError('Gateway', 504, 'HTTP'))
    const add = await preview(dialog)
    fireEvent.click(add)
    await dialog.findByRole('alert')
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Anderer Zeitraum' }).disabled).toBe(true)
    fireEvent.click(add)
    await screen.findByText('1 Artikel hinzugefügt')
    expect(server).toHaveLength(1)
  })

  it('unlocks the choice when creating is refused', async () => {
    const { dialog } = await open()
    create().mockRejectedValueOnce(new ApiError('Zu viele', 422, 'VALIDATION'))
    fireEvent.click(await preview(dialog))
    await dialog.findByRole('alert')
    expect(nameField(dialog).disabled).toBe(false)
  })

  it('leaves a newer dialog open when a send ends whose own was closed by another week', async () => {
    const { dialog } = await open()
    let answer = () => {}
    create().mockImplementationOnce(
      ({ name }) =>
        new Promise((resolve) => {
          answer = () => {
            server.push(list(20, name))
            resolve(server[0])
          }
        }),
    )
    fireEvent.click(await preview(dialog))
    await waitFor(() => expect(create()).toHaveBeenCalled())
    fireEvent.click(screen.getByLabelText('Nächste Woche'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Einkaufsliste erstellen' })
    await waitFor(() => expect(button.disabled).toBe(false))
    fireEvent.click(button)
    await screen.findByRole('dialog')
    answer()
    await screen.findByText('1 Artikel hinzugefügt')
    screen.getByRole('dialog')
  })

  it('presets the first group when several plans without the own are shown', async () => {
    vi.mocked(foodly.listGroups).mockResolvedValue([
      { id: 4, name: 'WG', owner: 1, members: [2] },
      { id: 5, name: 'Familie', owner: 1, members: [2] },
    ])
    const { dialog } = await open('/planner?plan=4,5')
    dialog.getByText('Sie gehört der Gruppe „WG“.')
  })

  it('stays usable in an empty week and says that nothing is planned', async () => {
    vi.mocked(foodly.mealPlan.list).mockResolvedValue([])
    const { dialog } = await open()
    fireEvent.click(dialog.getByRole('button', { name: 'Weiter' }))
    await dialog.findByText('In diesem Zeitraum ist nichts geplant.')
  })

  it('is off offline with a hint, and not in the month', async () => {
    network.offline = true
    const button = await renderPage()
    fireEvent.click(button)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Eine Einkaufsliste erstellen ist offline nicht möglich.',
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Monat' }))
    expect(screen.queryByRole('button', { name: 'Einkaufsliste erstellen' })).toBeNull()
  })

  it('is locked while the week loads or when it failed', async () => {
    vi.mocked(foodly.mealPlan.list).mockRejectedValue(new Error('weg'))
    render(
      <MemoryRouter useTransitions={false} initialEntries={['/planner']}>
        <TooltipProvider>
          <Planner />
        </TooltipProvider>
      </MemoryRouter>,
    )
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Einkaufsliste erstellen' })
    expect(button.disabled).toBe(true)
    await screen.findByText('Plan konnte nicht geladen werden')
    expect(button.disabled).toBe(true)
  })
})
