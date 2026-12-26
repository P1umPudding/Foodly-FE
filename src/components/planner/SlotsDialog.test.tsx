// „Slots verwalten“ (#848) against a spied `foodly`; the harness holds the slots like the planner page.
import { useRef } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../../api'
import type { Group, MealSlot } from '../../api/protocol'
import { useMealSlots } from '../../planner/usePlanEntries'
import type { PlanTarget } from '../../planner/urlState'
import { mealSlots } from '../../test/mealSlots'
import { setViewport } from '../../test/viewport'
import { SlotsDialog } from './SlotsDialog'

const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../../hooks/useOffline', async (original) => ({
  ...(await original<typeof import('../../hooks/useOffline')>()),
  useOffline: () => network.offline,
}))

const wg: Group = { id: 4, name: 'WG', owner: 1, members: [2] }
const api = foodly.mealPlan.slots
const conflict = (code: string) => new ApiError('nope', 409, code, true)

let server: MealSlot[]
beforeEach(() => {
  setViewport(1200)
  network.offline = false
  onEntriesChanged.mockClear()
  server = mealSlots
  vi.spyOn(api, 'list').mockImplementation(() => Promise.resolve(server))
})
afterEach(() => vi.restoreAllMocks())

let reload = () => {}
const onEntriesChanged = vi.fn(() => reload())
function Harness({ plan }: { plan: PlanTarget }) {
  const slots = useMealSlots(1)
  reload = slots.reload
  const ref = useRef<HTMLButtonElement>(null)
  return (
    <SlotsDialog
      open
      slots={slots}
      groups={[wg]}
      plan={plan}
      returnFocusTo={ref}
      onEntriesChanged={onEntriesChanged}
      onClose={() => {}}
    />
  )
}
async function open(plan: PlanTarget = 'me') {
  render(
    <TooltipProvider>
      <Harness plan={plan} />
    </TooltipProvider>,
  )
  await screen.findByRole('list', { name: 'Slots' })
}

const names = () =>
  within(screen.getByRole('list', { name: 'Slots' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent)
async function choose(slot: string, action: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: `Aktionen für „${slot}“` }), { key: 'Enter' })
  fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: action }))
}
const nameField = () => screen.findByRole<HTMLInputElement>('textbox', { name: 'Name' })
const addButton = () => screen.getByRole('button', { name: 'Slot hinzufügen' })
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))

it('adds a slot with name, icon and the first free colour to the chosen plan', async () => {
  const create = vi.spyOn(api, 'create').mockImplementation((input) => {
    const slot = { ...mealSlots[0], id: 99, groupId: 4, name: input.name, position: 3 }
    server = [...server, slot]
    return Promise.resolve(slot)
  })
  await open('me')
  fireEvent.click(screen.getByRole('radio', { name: 'WG' }))
  screen.getByText('Gilt für alle Mitglieder der Gruppe.')
  fireEvent.click(addButton())
  const field = await nameField()
  expect(document.activeElement).toBe(field)
  expect(screen.getByRole('radio', { name: 'Rot' }).getAttribute('aria-checked')).toBe('true')
  fireEvent.change(field, { target: { value: '  Snack ' } })
  fireEvent.click(screen.getByRole('radio', { name: 'Blau' }))
  save()
  await waitFor(() => expect(names()).toEqual(['Frühstück', 'Mittag', 'Abend', 'Snack']))
  expect(create).toHaveBeenCalledExactlyOnceWith({
    groupId: 4,
    name: 'Snack',
    icon: 'lucide:utensils',
    color: '#1e3a8a',
  })
  await waitFor(() => expect(document.activeElement).toBe(addButton()))
  fireEvent.click(screen.getByRole('radio', { name: 'Ich' }))
  expect(names()).toEqual(['Frühstück', 'Mittag', 'Abend'])
})

it('sends only what was edited, and nothing when nothing was', async () => {
  const update = vi.spyOn(api, 'update').mockImplementation((id, patch) => {
    server = server.map((s) => (s.id === id ? { ...s, ...patch } : s))
    return Promise.resolve(server.find((s) => s.id === id)!)
  })
  await open()
  await choose('Mittag', 'Bearbeiten')
  expect((await nameField()).value).toBe('Mittag')
  save()
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Aktionen für „Mittag“' })),
  )
  expect(update).not.toHaveBeenCalled()

  await choose('Mittag', 'Bearbeiten')
  fireEvent.change(await nameField(), { target: { value: 'Lunch' } })
  save()
  await waitFor(() => expect(names()).toEqual(['Frühstück', 'Lunch', 'Abend']))
  expect(update).toHaveBeenCalledExactlyOnceWith(2, { name: 'Lunch' })
})

it.each([
  ['SLOT_NAME_TAKEN', 'In diesem Plan gibt es schon einen Slot mit diesem Namen.'],
  ['TOO_MANY_SLOTS', 'Ein Plan hat höchstens 12 Slots.'],
])('explains %s and keeps the form', async (code, text) => {
  vi.spyOn(api, 'create').mockRejectedValue(conflict(code))
  await open()
  fireEvent.click(addButton())
  fireEvent.change(await nameField(), { target: { value: 'abend' } })
  save()
  expect((await screen.findByRole('alert')).textContent).toBe(text)
  expect((await nameField()).value).toBe('abend')
})

it('goes back to a fresh list when the slot is gone', async () => {
  vi.spyOn(api, 'update').mockImplementation(() => {
    server = server.filter((s) => s.id !== 2)
    return Promise.reject(new ApiError('not found', 404, 'NOT_FOUND', true))
  })
  await open()
  await choose('Mittag', 'Bearbeiten')
  fireEvent.change(await nameField(), { target: { value: 'Lunch' } })
  save()
  expect((await screen.findByRole('alert')).textContent).toMatch(/gibt es nicht mehr/)
  await waitFor(() => expect(names()).toEqual(['Frühstück', 'Abend']))
})

it('sorts by keyboard, one request after the other', async () => {
  let first = () => {}
  const reorder = vi
    .spyOn(api, 'reorder')
    .mockImplementationOnce(() => new Promise((resolve) => (first = () => resolve([]))))
    .mockImplementationOnce((_, ids) => {
      server = ids.map((id) => mealSlots.find((s) => s.id === id)!)
      return Promise.resolve(server)
    })
  await open()
  await choose('Abend', 'Nach oben')
  expect(names()).toEqual(['Frühstück', 'Abend', 'Mittag'])
  screen.getByText('Abend ist jetzt an Position 2 von 3')
  await choose('Abend', 'Nach oben')
  expect(names()).toEqual(['Abend', 'Frühstück', 'Mittag'])
  await waitFor(() => expect(reorder).toHaveBeenCalledTimes(1))
  first()
  await waitFor(() => expect(reorder).toHaveBeenCalledTimes(2))
  expect(reorder.mock.calls).toEqual([
    [null, [1, 3, 2]],
    [null, [3, 1, 2]],
  ])
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2))
  expect(names()).toEqual(['Abend', 'Frühstück', 'Mittag'])
})

it('puts the last saved order back when a move fails, without waiting for the reload', async () => {
  vi.spyOn(api, 'reorder').mockResolvedValueOnce([]).mockRejectedValueOnce(new ApiError('HTTP 500', 500))
  await open(4)
  vi.spyOn(api, 'list').mockReturnValue(new Promise(() => {}))
  await choose('Frühstück', 'Nach unten')
  await choose('Frühstück', 'Nach unten')
  expect(names()).toEqual(['Mittag', 'Abend', 'Frühstück'])
  expect((await screen.findByRole('alert')).textContent).toMatch(/^Reihenfolge nicht gespeichert: /)
  expect(names()).toEqual(['Mittag', 'Frühstück', 'Abend'])
  expect(vi.mocked(api.reorder).mock.calls).toEqual([
    [4, [42, 41, 43]],
    [4, [42, 43, 41]],
  ])
  // The notice is about this plan only.
  fireEvent.click(screen.getByRole('radio', { name: 'Ich' }))
  expect(screen.queryByRole('alert')).toBeNull()
})

it('keeps a move over a refresh, and a new slot waits for it', async () => {
  let saved = () => {}
  vi.spyOn(api, 'reorder').mockReturnValue(new Promise((resolve) => (saved = () => resolve([]))))
  const create = vi.spyOn(api, 'create').mockResolvedValue({ ...mealSlots[0], id: 99, name: 'Snack' })
  await open()
  await choose('Abend', 'Nach oben')
  await act(async () => reload())
  expect(api.list).toHaveBeenCalledTimes(2)
  expect(names()).toEqual(['Frühstück', 'Abend', 'Mittag'])
  fireEvent.click(addButton())
  fireEvent.change(await nameField(), { target: { value: 'Snack' } })
  save()
  await act(async () => {})
  expect(create).not.toHaveBeenCalled()
  saved()
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
})

it('loads the slots again when someone else changed them, and says so', async () => {
  vi.spyOn(api, 'reorder').mockImplementation(() => {
    server = [...mealSlots, { ...mealSlots[0], id: 77, name: 'Snack' }]
    return Promise.reject(conflict('SLOTS_CHANGED'))
  })
  await open()
  await choose('Frühstück', 'Nach unten')
  expect((await screen.findByRole('alert')).textContent).toMatch(/inzwischen geändert/)
  await waitFor(() => expect(names()).toEqual(['Frühstück', 'Mittag', 'Abend', 'Snack']))
})

it('takes no 13th slot', async () => {
  server = Array.from({ length: 12 }, (_, k) => ({ ...mealSlots[0], id: 100 + k, name: `Slot ${k}` }))
  await open()
  fireEvent.click(addButton())
  expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull()
  expect(document.getElementById(addButton().getAttribute('aria-describedby')!)?.textContent).toBe(
    'Ein Plan hat höchstens 12 Slots.',
  )
})

it('Escape leaves the form first', async () => {
  await open()
  fireEvent.click(addButton())
  fireEvent.keyDown(await nameField(), { key: 'Escape' })
  await screen.findByRole('dialog', { name: 'Slots verwalten' })
})

it('is locked offline, with the hint', async () => {
  network.offline = true
  await open()
  screen.getByText('Slots verwalten ist offline nicht möglich.')
  fireEvent.click(addButton())
  expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Aktionen für „Mittag“' }), { key: 'Enter' })
  for (const item of within(await screen.findByRole('menu')).getAllByRole('menuitem'))
    expect(item.getAttribute('aria-disabled')).toBe('true')
})

describe('Löschen (#849)', () => {
  const remove = () =>
    vi.spyOn(api, 'remove').mockImplementation((id) => {
      server = server.filter((s) => s.id !== id)
      return Promise.resolve()
    })
  const withEntries = (id: number, entryCount: number) =>
    (server = server.map((s) => (s.id === id ? { ...s, entryCount } : s)))
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  it('an empty slot goes after a confirmation, focus to „Slot hinzufügen“', async () => {
    const spy = remove()
    await open()
    await choose('Mittag', 'Löschen')
    await screen.findByRole('dialog', { name: '„Mittag“ löschen?' })
    expect(screen.queryByRole('radio')).toBeNull()
    expect(spy).not.toHaveBeenCalled()
    press('Löschen')
    await waitFor(() => expect(names()).toEqual(['Frühstück', 'Abend']))
    expect(spy).toHaveBeenCalledExactlyOnceWith(2, undefined)
    expect(onEntriesChanged).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(document.activeElement).toBe(addButton()))
  })

  it('Abbrechen deletes nothing', async () => {
    const spy = remove()
    await open()
    await choose('Mittag', 'Löschen')
    await screen.findByRole('form', { name: 'Slot löschen' })
    press('Abbrechen')
    expect(names()).toEqual(['Frühstück', 'Mittag', 'Abend'])
    expect(spy).not.toHaveBeenCalled()
  })

  it('moves the entries of a filled slot, by default into the one before it', async () => {
    const spy = remove()
    withEntries(3, 12)
    await open()
    await choose('Abend', 'Löschen')
    await screen.findByText('In „Abend“ sind 12 Einträge (auch vergangene).')
    expect(screen.getByRole('radio', { name: 'In anderen Slot verschieben' }).getAttribute('aria-checked')).toBe('true')
    const target = screen.getByRole('combobox', { name: 'Verschieben nach' })
    expect(target.textContent).toBe('Mittag')
    fireEvent.keyDown(target, { key: 'Enter' })
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Frühstück', 'Mittag'])
    fireEvent.keyDown(screen.getByRole('option', { name: 'Frühstück' }), { key: 'Enter' })
    expect(spy).not.toHaveBeenCalled()
    press('Verschieben und löschen')
    await waitFor(() => expect(spy).toHaveBeenCalledExactlyOnceWith(3, { moveTo: 1 }))
  })

  it('takes the entries out of the plan only when that was chosen', async () => {
    const spy = remove()
    withEntries(1, 1)
    await open()
    await choose('Frühstück', 'Löschen')
    await screen.findByText('In „Frühstück“ ist 1 Eintrag (vergangene zählen mit).')
    fireEvent.click(screen.getByRole('radio', { name: 'Einträge aus dem Plan entfernen' }))
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(spy).not.toHaveBeenCalled()
    press('Entfernen und löschen')
    await waitFor(() => expect(spy).toHaveBeenCalledExactlyOnceWith(1, { entries: 'delete' }))
  })

  it('the last slot stays, with the reason', async () => {
    server = [mealSlots[0]]
    await open()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Aktionen für „Frühstück“' }), { key: 'Enter' })
    const item = within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Löschen' })
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(item.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Ein Plan braucht mindestens einen Slot.',
    )
    fireEvent.click(item)
    expect(screen.queryByRole('form')).toBeNull()
  })

  it('SLOT_NOT_EMPTY: loads the slots again and shows the choice', async () => {
    const spy = vi.spyOn(api, 'remove').mockImplementationOnce(() => {
      withEntries(2, 3)
      return Promise.reject(conflict('SLOT_NOT_EMPTY'))
    })
    await open()
    await choose('Mittag', 'Löschen')
    await screen.findByRole('form', { name: 'Slot löschen' })
    const loads = vi.mocked(api.list).mock.calls.length
    press('Löschen')
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Inzwischen sind Einträge/)
    await screen.findByText('In „Mittag“ sind 3 Einträge (auch vergangene).')
    expect(vi.mocked(api.list).mock.calls.length).toBe(loads + 1)
    expect(spy).toHaveBeenLastCalledWith(2, undefined)
    spy.mockResolvedValue(undefined)
    press('Verschieben und löschen')
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(2, { moveTo: 1 }))
  })

  it('SLOT_NOT_EMPTY shows the choice even before the slots are loaded again', async () => {
    vi.spyOn(api, 'remove').mockRejectedValue(conflict('SLOT_NOT_EMPTY'))
    await open()
    vi.spyOn(api, 'list').mockReturnValue(new Promise(() => {}))
    await choose('Mittag', 'Löschen')
    await screen.findByRole('form', { name: 'Slot löschen' })
    press('Löschen')
    await screen.findByText('In „Mittag“ sind Einträge.')
    screen.getByRole('radio', { name: 'In anderen Slot verschieben' })
  })

  it('a refresh doesn’t change what the button does', async () => {
    const spy = remove()
    withEntries(3, 2)
    await open()
    await choose('Abend', 'Löschen')
    await screen.findByRole('form', { name: 'Slot löschen' })
    server = [server[1], server[0], ...server.slice(2)]
    await act(async () => reload())
    expect(screen.getByRole('combobox').textContent).toBe('Mittag')
    // The target goes: nothing else takes its place.
    server = server.filter((s) => s.id !== 2)
    await act(async () => reload())
    expect(screen.getByRole('combobox').textContent).toBe('Slot wählen')
    press('Verschieben und löschen')
    expect((await screen.findByRole('alert')).textContent).toBe('Bitte wähle einen Slot für die Einträge.')
    expect(spy).not.toHaveBeenCalled()
    // The only one left.
    server = server.filter((s) => s.id === 3 || s.groupId !== null)
    await act(async () => reload())
    screen.getByText('Ein Plan braucht mindestens einen Slot.')
    expect(screen.queryByRole('radio')).toBeNull()
    const button = screen.getByRole('button', { name: 'Verschieben und löschen' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
  })

  it.each([
    [new ApiError('nope', 422, 'SLOT_NOT_IN_PLAN', true), /^Den gewählten Slot gibt es nicht mehr/],
    [conflict('LAST_SLOT'), /mindestens einen Slot/],
  ])('explains why it failed and keeps the form', async (err, text) => {
    withEntries(3, 2)
    vi.spyOn(api, 'remove').mockRejectedValue(err)
    await open()
    await choose('Abend', 'Löschen')
    await screen.findByRole('form', { name: 'Slot löschen' })
    press('Verschieben und löschen')
    expect((await screen.findByRole('alert')).textContent).toMatch(text)
    screen.getByRole('form', { name: 'Slot löschen' })
  })

  it('a slot that is gone already: back to the list, which says so', async () => {
    vi.spyOn(api, 'remove').mockImplementation(() => {
      server = server.filter((s) => s.id !== 2)
      return Promise.reject(new ApiError('not found', 404, 'NOT_FOUND', true))
    })
    await open()
    await choose('Mittag', 'Löschen')
    await screen.findByRole('form', { name: 'Slot löschen' })
    press('Löschen')
    expect((await screen.findByRole('alert')).textContent).toMatch(/gibt es nicht mehr/)
    await waitFor(() => expect(names()).toEqual(['Frühstück', 'Abend']))
    expect(document.activeElement).toBe(addButton())
  })
})

describe('Uhrzeit und Standard-Portionen (#850)', () => {
  const time = () => screen.getByLabelText<HTMLInputElement>('Ungefähre Uhrzeit')
  const servings = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Standard-Portionen' })
  const set = (field: HTMLInputElement, value: string) => fireEvent.change(field, { target: { value } })
  const update = () =>
    vi.spyOn(api, 'update').mockImplementation((id, patch) => {
      server = server.map((s) => (s.id === id ? { ...s, ...patch } : s))
      return Promise.resolve(server.find((s) => s.id === id)!)
    })

  it('sets both, and emptying them sends null', async () => {
    const spy = update()
    await open()
    await choose('Mittag', 'Bearbeiten')
    await nameField()
    set(time(), '12:30')
    set(servings(), '2,5')
    save()
    await waitFor(() => expect(names()).toEqual(['Frühstück', 'Mittag ~12:30 Uhr', 'Abend']))
    expect(spy).toHaveBeenLastCalledWith(2, { time: '12:30', defaultServings: 2.5 })

    await choose('Mittag', 'Bearbeiten')
    await nameField()
    expect([time().value, servings().value]).toEqual(['12:30', '2,5'])
    set(time(), '')
    set(servings(), '')
    save()
    await waitFor(() => expect(names()).toEqual(['Frühstück', 'Mittag', 'Abend']))
    expect(spy).toHaveBeenLastCalledWith(2, { time: null, defaultServings: null })
  })

  it('a new slot gets them, too', async () => {
    const create = vi.spyOn(api, 'create').mockResolvedValue({ ...mealSlots[0], id: 99, name: 'Kaffee' })
    await open()
    fireEvent.click(addButton())
    set(await nameField(), 'Kaffee')
    set(time(), '16:00')
    set(servings(), '2')
    save()
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Kaffee', time: '16:00', defaultServings: 2 }))
  })

  it.each(['zwei', '0', '10000'])('takes no „%s“ as servings', async (typed) => {
    const spy = update()
    await open()
    await choose('Mittag', 'Bearbeiten')
    await nameField()
    set(servings(), typed)
    expect(screen.queryByRole('alert')).toBeNull()
    save()
    expect(document.activeElement).toBe(servings())
    expect(screen.getByRole('alert').textContent).toMatch(/eine Zahl/)
    expect(spy).not.toHaveBeenCalled()
  })
})
