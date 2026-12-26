// The planner page against the API (REST, the test default), with foodly spied on (#664).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { toast, TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import type { Group, MealPlanEntry, MealSlot } from '../api/protocol'
import { chooseSlot, mealSlots, slotField, slotIdOf } from '../test/mealSlots'
import { setViewport } from '../test/viewport'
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

const wg: Group = { id: 4, name: 'WG', owner: 1, members: [2] }
const family: Group = { id: 5, name: 'Familie', owner: 2, members: [1] }

const entry = (over: Partial<MealPlanEntry> & Pick<MealPlanEntry, 'id' | 'date' | 'meal'>): MealPlanEntry => ({
  groupId: null,
  slotId: slotIdOf(over.meal, over.groupId),
  position: 0,
  servings: null,
  text: null,
  createdBy: 1,
  recipe: null,
  ...over,
})
const week = [
  entry({ id: 1, date: '2026-12-14', meal: 'dinner', recipe: { id: 3, name: 'Pfannkuchen', mainImage: null } }),
  entry({ id: 2, date: '2026-12-16', meal: 'lunch', text: 'Reste' }),
  entry({ id: 3, date: '2026-12-16', meal: 'dinner', groupId: 4, recipe: { id: 8, name: null, mainImage: null } }),
]

function Location() {
  const { search } = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <output data-testid="search">{search}</output>
      <button onClick={() => void navigate(-1)}>Browser zurück</button>
    </>
  )
}

function renderPage(path = '/planner') {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <TooltipProvider>
        <Routes>
          <Route
            path="/planner"
            element={
              <>
                <Planner />
                <Location />
              </>
            }
          />
        </Routes>
      </TooltipProvider>
    </MemoryRouter>,
  )
}

const search = () => screen.getByTestId('search').textContent
const todayMark = () => document.querySelector('[aria-current="date"]')
const cell = (name: string) => screen.getByRole('group', { name })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 16, 9, 30))
  setViewport(1200)
  vi.spyOn(foodly.mealPlan.slots, 'list').mockResolvedValue(mealSlots)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  network.offline = false
})

describe('Planner', () => {
  it('shows this week’s entries per day and meal', async () => {
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage()
    await screen.findByTestId('week-grid')
    expect(todayMark()?.textContent).toBe('Mi 16.12.Heute')
    expect(list).toHaveBeenCalledWith({ from: '2026-12-14', to: '2026-12-20' })
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('14.–20. Dez.')
    expect(within(cell('Mo 14.12., Abend')).getByRole('link', { name: 'Pfannkuchen' }).getAttribute('href')).toBe(
      '/recipes/3',
    )
    within(cell('Mi 16.12., Mittag')).getByText('Reste')
    within(cell('Mi 16.12., Abend')).getByText('Kein Zugriff')
    await within(cell('Mi 16.12., Abend')).findByRole('img', { name: 'Gruppe WG' })
  })

  describe('with a „Snack“ slot in the group’s plan (#845)', () => {
    const snack: MealSlot = { ...mealSlots[3], id: 44, name: 'Snack', position: 3 }
    const snackEntry = { ...entry({ id: 5, date: '2026-12-15', meal: 'lunch', groupId: 4, text: 'Obst' }), slotId: 44 }
    const rowsOfTuesday = () =>
      screen.getAllByRole('group', { name: /^Di 15\.12\., / }).map((c) => c.getAttribute('aria-label')?.split(', ')[1])

    beforeEach(() => {
      vi.spyOn(foodly.mealPlan.slots, 'list').mockResolvedValue([...mealSlots, snack])
      vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([...week, snackEntry])
      vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
      vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    })

    it.each([
      ['/planner?plan=4', ['Frühstück', 'Mittag', 'Abend', 'Snack']],
      ['/planner?plan=me', ['Frühstück', 'Mittag', 'Abend']],
      ['/planner', ['Frühstück', 'Mittag', 'Abend', 'Snack']],
    ])('shows the rows of the chosen plans for %s', async (path, rows) => {
      renderPage(path)
      await screen.findByTestId('week-grid')
      expect(rowsOfTuesday()).toEqual(rows)
    })

    it('plans into it from „Alle“: the group’s plan, its slot, and the toast names it', async () => {
      const create = vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue({ ...snackEntry, date: '2026-12-23' })
      const success = vi.spyOn(toast, 'success')
      renderPage()
      await screen.findByTestId('week-grid')
      fireEvent.click(screen.getByRole('button', { name: 'Mi 16.12., Snack: einplanen' }))
      const dialog = within(await screen.findByRole('dialog'))
      expect(slotField().textContent).toBe('Snack')
      expect(dialog.getByRole('radio', { name: 'WG' }).getAttribute('aria-checked')).toBe('true')
      fireEvent.click(dialog.getByRole('radio', { name: 'Freitext' }))
      fireEvent.change(dialog.getByRole('textbox', { name: 'Freitext' }), { target: { value: 'Nüsse' } })
      fireEvent.click(dialog.getByRole('button', { name: 'Einplanen' }))
      await waitFor(() => expect(success).toHaveBeenCalledWith('Eingeplant: Mi 23.12., Snack'))
      expect(create).toHaveBeenCalledWith({ date: '2026-12-16', slotId: 44, groupId: 4, text: 'Nüsse' })
    })

    it('loads slots and plan again, once, for a slot it doesn’t know, and keeps the entry in view', async () => {
      vi.mocked(foodly.mealPlan.slots.list).mockResolvedValue(mealSlots)
      renderPage()
      await screen.findByText('Obst')
      within(cell('Di 15.12., Überlegungen')).getByText('Obst')
      expect(screen.queryByRole('button', { name: /Überlegungen: einplanen/ })).toBeNull()
      await waitFor(() => expect(foodly.mealPlan.slots.list).toHaveBeenCalledTimes(2))
      await act(async () => {})
      expect(foodly.mealPlan.slots.list).toHaveBeenCalledTimes(2)
      expect(foodly.mealPlan.list).toHaveBeenCalledTimes(2)
    })

    it('shows every entry once, „Überlegungen“ of all plans in the last row (#847)', async () => {
      const idea = (id: number, groupId: number | null, text: string) => ({
        ...snackEntry,
        id,
        groupId,
        text,
        slotId: null,
      })
      vi.mocked(foodly.mealPlan.list).mockResolvedValue([
        ...week,
        snackEntry,
        idea(20, null, 'Meine Idee'),
        idea(21, 4, 'Idee der WG'),
      ])
      renderPage()
      await screen.findByTestId('week-grid')
      expect(rowsOfTuesday().slice(-1)).toEqual(['Überlegungen'])
      expect(screen.getAllByRole('group', { name: /Überlegungen$/ })).toHaveLength(1)
      for (const text of ['Meine Idee', 'Idee der WG']) within(cell('Di 15.12., Überlegungen')).getByText(text)
      for (const text of ['Reste', 'Obst', 'Kein Zugriff', 'Pfannkuchen', 'Meine Idee', 'Idee der WG'])
        expect(screen.getAllByText(text)).toHaveLength(1)

      setViewport(390)
      fireEvent.click(toggle('Ich'))
      await screen.findAllByRole('region')
      const list = within(cell('Di 15.12., Überlegungen'))
      expect(list.getByText('Überlegungen').tagName).toBe('H4')
      list.getByText('Meine Idee')
      expect(screen.queryByText('Idee der WG')).toBeNull()
      expect(screen.queryByRole('group', { name: 'Mi 16.12., Überlegungen' })).toBeNull()
    })

    it('lists „Überlegungen“ in the month and its day, too (#847)', async () => {
      vi.mocked(foodly.mealPlan.list).mockResolvedValue([{ ...snackEntry, slotId: null }, ...week])
      renderPage('/planner?view=month&date=2026-12-15')
      const grid = within(await screen.findByTestId('month-grid'))
      expect(grid.getAllByText('Obst')).toHaveLength(1)
      within(cell('Di 15.12., Überlegungen')).getByText('Obst')
      expect(screen.getAllByText('Obst')).toHaveLength(2)
    })

    it('names the plan as a group’s when the groups can’t be loaded (#847)', async () => {
      vi.mocked(foodly.listGroups).mockRejectedValue(new Error('weg'))
      renderPage()
      await screen.findByTestId('week-grid')
      fireEvent.click(screen.getByRole('button', { name: 'Mi 16.12., Snack: einplanen' }))
      const dialog = within(await screen.findByRole('dialog'))
      expect(dialog.getByRole('radio', { name: 'Gruppe' }).getAttribute('aria-checked')).toBe('true')
    })

    it('shows the error card when the slots fail, and tries again', async () => {
      vi.mocked(foodly.mealPlan.slots.list).mockRejectedValueOnce(new Error('weg'))
      renderPage()
      await screen.findByText('Plan konnte nicht geladen werden')
      fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
      await screen.findByTestId('week-grid')
    })
  })

  it('steps by week, jumps back to today, and Back restores the previous week', async () => {
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([])
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage('/planner?view=week&date=2026-12-03')
    await screen.findByText('Noch nichts geplant')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('30. Nov. – 6. Dez.')

    fireEvent.click(screen.getByRole('button', { name: 'Nächste Woche' }))
    expect(search()).toBe('?view=week&date=2026-12-10')
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ from: '2026-12-07', to: '2026-12-13' }))

    fireEvent.click(screen.getByRole('button', { name: 'Vorige Woche' }))
    fireEvent.click(screen.getByRole('button', { name: 'Vorige Woche' }))
    expect(search()).toBe('?view=week&date=2026-11-26')

    fireEvent.click(screen.getByRole('button', { name: 'Heute' }))
    expect(search()).toBe('?view=week&date=2026-12-16')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('14.–20. Dez.')

    fireEvent.click(screen.getByRole('button', { name: 'Browser zurück' }))
    expect(search()).toBe('?view=week&date=2026-11-26')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('23.–29. Nov.')
  })

  it('switches between week and month, keeps view and date in the URL and loads the month’s whole grid', async () => {
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage()
    await screen.findByTestId('week-grid')

    fireEvent.click(screen.getByRole('radio', { name: 'Monat' }))
    expect(search()).toBe('?view=month&date=2026-12-16')
    await screen.findByTestId('month-grid')
    expect(list).toHaveBeenLastCalledWith({ from: '2026-11-30', to: '2027-01-03' })
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Dez. 2026')
    expect(screen.getByRole('radio', { name: 'Monat' }).getAttribute('aria-checked')).toBe('true')

    fireEvent.click(screen.getByRole('radio', { name: 'Woche' }))
    expect(search()).toBe('?view=week&date=2026-12-16')
    await screen.findByTestId('week-grid')
    fireEvent.click(screen.getByRole('button', { name: 'Browser zurück' }))
    expect(search()).toBe('?view=month&date=2026-12-16')
    await screen.findByTestId('month-grid')
  })

  it('shows the month with today’s list below, and a click on a day selects it', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage('/planner?view=week&date=2026-12-16')
    fireEvent.click(await screen.findByRole('radio', { name: 'Monat' }))
    await screen.findByTestId('month-grid')
    const day = screen.getByRole('region', { name: 'Mi 16.12., Heute' })
    expect(within(day).getByText('Reste')).toBeTruthy()
    within(day).getByText('Kein Zugriff')
    const today = screen.getByRole('button', { name: 'Mi 16.12., 2 Einträge: Reste, Kein Zugriff' })
    expect(today.getAttribute('aria-pressed')).toBe('true')
    expect(todayMark()).toBe(today)

    fireEvent.click(screen.getByRole('button', { name: 'Mo 14.12., 1 Eintrag: Pfannkuchen' }))
    expect(search()).toBe('?view=month&date=2026-12-14')
    // The month stays; the list below shows the chosen day.
    screen.getByTestId('month-grid')
    const monday = screen.getByRole('region', { name: 'Mo 14.12.' })
    expect(within(monday).getByRole('link', { name: 'Pfannkuchen' }).getAttribute('href')).toBe('/recipes/3')
    expect(screen.getByRole('button', { name: 'Mo 14.12., 1 Eintrag: Pfannkuchen' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(today.getAttribute('aria-pressed')).toBe('false')
    // Picking a day of the same month replaces: Back leaves the month instead of walking through the picked days.
    // So does „Heute“ within today's month.
    fireEvent.click(screen.getByRole('button', { name: 'Heute' }))
    expect(search()).toBe('?view=month&date=2026-12-16')
    fireEvent.click(screen.getByRole('button', { name: 'Browser zurück' }))
    expect(search()).toBe('?view=week&date=2026-12-16')
  })

  it('steps by month to the 1st, back to today in today’s month, and a day of the next month switches to it', async () => {
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([])
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage('/planner?view=month&date=2026-12-16')
    await screen.findByTestId('month-grid')

    fireEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }))
    expect(search()).toBe('?view=month&date=2027-01-01')
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ from: '2026-12-28', to: '2027-01-31' }))
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Jan. 2027')
    await screen.findByRole('region', { name: 'Fr 01.01.' })

    fireEvent.click(screen.getByRole('button', { name: 'Voriger Monat' }))
    expect(search()).toBe('?view=month&date=2026-12-16')

    // An empty month still shows its grid and the day's empty meals.
    await screen.findByTestId('month-grid')
    expect(screen.queryByText('Noch nichts geplant')).toBeNull()
    expect(screen.getAllByRole('button', { name: /^Mi 16\.12\., .*: einplanen$/ })).toHaveLength(3)

    fireEvent.click(await screen.findByRole('button', { name: 'Sa 02.01., nichts geplant' }))
    expect(search()).toBe('?view=month&date=2027-01-02')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Jan. 2027')
  })

  it('shows the used slots on the phone and the tapped day’s list below', async () => {
    setViewport(390)
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage('/planner?view=month&date=2026-12-16')
    const today = await screen.findByRole('button', { name: 'Mi 16.12., 2 Einträge: Mittag, Abend' })
    expect(within(today).getAllByTestId('slot-icon')).toHaveLength(2)
    expect(within(today).queryByText('Reste')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Mo 14\.12\., 1 Eintrag: / }))
    within(screen.getByRole('region', { name: 'Mo 14.12.' })).getByRole('button', { name: 'Pfannkuchen bearbeiten' })
  })

  const toggle = (name: string) => screen.getByRole('button', { name })
  const pressed = (name: string) => toggle(name).getAttribute('aria-pressed') === 'true'
  const params = () => new URLSearchParams(search() ?? '')

  it('filters by plans in the FE and keeps the filter in the URL', async () => {
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage()
    await screen.findByRole('button', { name: 'Pfannkuchen bearbeiten' })
    await screen.findByRole('button', { name: 'WG' })
    expect(pressed('Alle')).toBe(true)

    fireEvent.click(toggle('Ich'))
    expect(search()).toBe('?view=week&date=2026-12-16&plan=me')
    expect([pressed('Alle'), pressed('Ich'), pressed('WG')]).toEqual([false, true, false])
    expect(screen.queryByText('Kein Zugriff')).toBeNull()
    screen.getByText('Reste')

    // The last plan switched off: „Alle“ again.
    fireEvent.click(toggle('Ich'))
    expect(search()).toBe('?view=week&date=2026-12-16')

    fireEvent.click(toggle('WG'))
    expect(search()).toBe('?view=week&date=2026-12-16&plan=4')
    screen.getByText('Kein Zugriff')
    expect(screen.queryByText('Reste')).toBeNull()

    // Back goes through the filters, „Alle“ resets them.
    fireEvent.click(toggle('Browser zurück'))
    expect(search()).toBe('?view=week&date=2026-12-16')
    fireEvent.click(toggle('WG'))
    fireEvent.click(toggle('Alle'))
    expect(search()).toBe('?view=week&date=2026-12-16')
    expect(pressed('WG')).toBe(false)
    fireEvent.click(toggle('WG'))

    // Every plan chosen is „Alle“ too.
    fireEvent.click(toggle('Ich'))
    expect(search()).toBe('?view=week&date=2026-12-16')
    expect([pressed('Alle'), pressed('Ich'), pressed('WG')]).toEqual([true, false, false])
    // One request for every filter.
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('shows „Ich“ and two of three groups together, in the week and the month (#900)', async () => {
    const friends: Group = { ...wg, id: 6, name: 'Freunde' }
    const text = (id: number, groupId: number | null, name: string) => ({ ...week[1], id, groupId, text: name })
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([
      text(11, null, 'Meins'),
      { ...text(12, 4, 'Von WG'), slotId: slotIdOf('dinner', 4) },
      { ...text(13, 5, 'Von Familie'), slotId: slotIdOf('breakfast', 5) },
      { ...text(14, 6, 'Von Freunden'), slotId: null, date: '2026-12-15' },
    ])
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg, family, friends])
    renderPage()
    await screen.findByText('Von Freunden')
    fireEvent.pointerDown(await screen.findByRole('button', { name: 'Gruppe wählen' }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'WG' }))
    expect(params().get('plan')).toBe('4')
    // The menu stays open for the next group.
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Familie' }))
    expect(screen.getByRole('menuitemcheckbox', { name: 'WG' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect((await screen.findByRole('button', { name: '2 Gruppen: WG, Familie' })).textContent).toBe('2 Gruppen')
    expect(screen.queryByText('Meins')).toBeNull()

    fireEvent.click(toggle('Ich'))
    expect(params().get('plan')).toBe('me,4,5')
    for (const name of ['Meins', 'Von WG', 'Von Familie']) screen.getByText(name)
    expect(screen.queryByText('Von Freunden')).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: 'Monat' }))
    await screen.findByTestId('month-grid')
    expect(params().get('plan')).toBe('me,4,5')
    expect(screen.getAllByText('Meins').length).toBeGreaterThan(0)
    expect(screen.queryByText('Von Freunden')).toBeNull()
  })

  it('plans for the first chosen group when „Ich“ is not shown, and a group switches off again', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([])
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg, family])
    renderPage('/planner?plan=5,4')
    fireEvent.click(await screen.findByRole('button', { name: 'Rezept einplanen' }))
    const dialog = within(await screen.findByRole('dialog'))
    dialog.getByRole('button', { name: 'Gruppe: WG' })
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.pointerDown(screen.getByRole('button', { name: '2 Gruppen: WG, Familie' }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'WG' }))
    expect(params().get('plan')).toBe('5')
  })

  it('restores the selection from the URL, leaving out unknown groups', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg, family])
    renderPage('/planner?plan=77,5')
    await screen.findByRole('button', { name: 'Gruppe: Familie' })
    expect(await screen.findByText('Noch nichts geplant')).toBeTruthy()
  })

  it('shows every plan for a group the user isn’t in', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage('/planner?plan=77')
    await screen.findByRole('link', { name: 'Pfannkuchen' })
    expect(pressed('Alle')).toBe(true)
  })

  it('falls back to every plan when the groups fail to load', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockRejectedValue(new Error('down'))
    renderPage('/planner?plan=me,4')
    await screen.findByRole('link', { name: 'Pfannkuchen' })
    screen.getByText('Reste')
    screen.getByText('Kein Zugriff')
    // The filter stays in the URL for when the groups load again.
    fireEvent.click(screen.getByRole('button', { name: 'Nächste Woche' }))
    expect(new URLSearchParams(search() ?? '').get('plan')).toBe('me,4')
  })

  it('„Heute“ on today’s week replaces', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([])
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage('/planner?view=week&date=2026-12-16')
    await screen.findByText('Noch nichts geplant')
    fireEvent.click(screen.getByRole('button', { name: 'Nächste Woche' }))
    expect(search()).toBe('?view=week&date=2026-12-23')
    fireEvent.click(screen.getByRole('button', { name: 'Heute' }))
    fireEvent.click(screen.getByRole('button', { name: 'Heute' }))
    fireEvent.click(screen.getByRole('button', { name: 'Browser zurück' }))
    expect(search()).toBe('?view=week&date=2026-12-23')
  })

  it('shows a skeleton, then an error with „Erneut versuchen“ that loads again', async () => {
    let fail!: (e: Error) => void
    const list = vi
      .spyOn(foodly.mealPlan, 'list')
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
      .mockResolvedValueOnce(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage()
    expect(screen.getByTestId('planner-skeleton')).toBeTruthy()
    await act(async () => fail(new Error('Server nicht erreichbar')))
    screen.getByText('Plan konnte nicht geladen werden')
    expect(screen.queryByTestId('planner-skeleton')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    await screen.findByRole('link', { name: 'Pfannkuchen' })
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('plans from „Rezept einplanen“ for today’s dinner and loads the week again', async () => {
    const saved = entry({ id: 7, date: '2026-12-16', meal: 'dinner', groupId: 4, text: 'Essen gehen' })
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValueOnce([]).mockResolvedValueOnce([saved])
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    const create = vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue(saved)
    renderPage('/planner?plan=4')
    fireEvent.click(await screen.findByRole('button', { name: 'Rezept einplanen' }))
    const dialog = within(await screen.findByRole('dialog'))
    await waitFor(() => expect(slotField().textContent).toBe('Abend'))
    // The filter's group is the preset plan.
    expect(dialog.getByRole('radio', { name: 'WG' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(dialog.getByRole('radio', { name: 'Freitext' }))
    fireEvent.change(dialog.getByRole('textbox', { name: 'Freitext' }), { target: { value: 'Essen gehen' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Einplanen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(create).toHaveBeenCalledWith({ date: '2026-12-16', slotId: 43, groupId: 4, text: 'Essen gehen' })
    expect(list).toHaveBeenCalledTimes(2)
    within(await screen.findByRole('group', { name: 'Mi 16.12., Abend' })).getByText('Essen gehen')
  })

  it('says where an entry went that the shown week doesn’t contain', async () => {
    const saved = entry({ id: 7, date: '2026-12-23', meal: 'lunch', text: 'Essen gehen' })
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([])
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
    vi.spyOn(foodly.mealPlan, 'create').mockResolvedValue(saved)
    const success = vi.spyOn(toast, 'success')
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Rezept einplanen' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.click(dialog.getByRole('radio', { name: 'Freitext' }))
    fireEvent.change(dialog.getByRole('textbox', { name: 'Freitext' }), { target: { value: 'Essen gehen' } })
    await chooseSlot('Mittag')
    fireEvent.click(dialog.getByRole('button', { name: 'Einplanen' }))
    await waitFor(() => expect(success).toHaveBeenCalledWith('Eingeplant: Mi 23.12., Mittag'))
  })

  it('shows „Noch nichts geplant“ for an empty week', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([])
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage()
    await screen.findByText('Noch nichts geplant')
  })

  it('loads again, without the skeleton, when the page becomes visible, and computes today anew', async () => {
    const later = [...week, entry({ id: 9, date: '2026-12-17', meal: 'lunch', text: 'Suppe' })]
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValueOnce(week).mockResolvedValueOnce(later)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage()
    await screen.findByText('Reste')

    vi.setSystemTime(new Date(2026, 11, 17, 7))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(screen.queryByTestId('planner-skeleton')).toBeNull()
    screen.getByText('Reste')
    await screen.findByText('Suppe')
    expect(list).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(todayMark()?.textContent).toBe('Do 17.12.Heute'))
  })

  it('loads again when the network is back', async () => {
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage()
    await screen.findByText('Reste')
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
  })

  it('ignores the tab going hidden', async () => {
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage()
    await screen.findByText('Reste')
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(list).toHaveBeenCalledTimes(1)
  })
})

// „Woche kopieren …“ (#670): the dialog itself has its own tests (CopyWeekDialog, Planner.copy.mock).
describe('Planner · Woche kopieren', () => {
  // Radix opens the menu on keyDown, not on click.
  const openMenu = async () => {
    const more = await screen.findByRole('button', { name: 'Weitere Aktionen' })
    await waitFor(() => expect((more as HTMLButtonElement).disabled).toBe(false))
    fireEvent.keyDown(more, { key: 'Enter' })
    return within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Woche kopieren …' })
  }

  it('sits under the week head’s ⋯, not in the month', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage('/planner?view=month&date=2026-12-16')
    await screen.findByTestId('month-grid')
    fireEvent.keyDown(screen.getByRole('button', { name: 'Weitere Aktionen' }), { key: 'Enter' })
    const monthMenu = await screen.findByRole('menu')
    expect(within(monthMenu).getAllByRole('menuitem')).toHaveLength(1)
    within(monthMenu).getByRole('menuitem', { name: 'Slots verwalten …' })
    fireEvent.keyDown(monthMenu, { key: 'Escape' })

    fireEvent.click(screen.getByRole('radio', { name: 'Woche' }))
    const menuTrigger = await screen.findByRole('button', { name: 'Weitere Aktionen' })
    fireEvent.click(await openMenu())
    const dialog = within(await screen.findByRole('dialog', { name: 'Woche kopieren' }))
    // „Alle“ copies the own plan by default.
    expect(dialog.getAllByRole('radio', { name: 'Ich' })[0].getAttribute('aria-checked')).toBe('true')
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Its menu entry is gone: focus goes back to ⋯.
    await waitFor(() => expect(document.activeElement).toBe(menuTrigger))
  })

  it('reports the copy and „Ansehen“ goes to the target week', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue({ data: [week[2]], skipped: 0 })
    const success = vi.spyOn(toast, 'success')
    renderPage('/planner?plan=4')
    const menuTrigger = await screen.findByRole('button', { name: 'Weitere Aktionen' })
    fireEvent.click(await openMenu())
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kopieren' }))
    await waitFor(() => expect(success).toHaveBeenCalled())
    const [text, options] = success.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }]
    expect(text).toBe('1 Eintrag kopiert')
    // Focus ends on ⋯. (The browser drops focus from ⋯ while the reload disables it, jsdom doesn't; Planner refocuses.)
    await waitFor(() => expect(document.activeElement).toBe(menuTrigger))
    expect(options.action.label).toBe('Ansehen')
    act(() => options.action.onClick())
    expect(search()).toBe('?view=week&date=2026-12-21&plan=4')
  })

  it('„Ansehen“ keeps what was chosen after copying', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg, family])
    vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue({ data: [week[2]], skipped: 0 })
    const success = vi.spyOn(toast, 'success')
    renderPage('/planner?plan=4')
    fireEvent.click(await openMenu())
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kopieren' }))
    await waitFor(() => expect(success).toHaveBeenCalled())
    fireEvent.click(await screen.findByRole('button', { name: 'Ich' }))
    const [, options] = success.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }]
    act(() => options.action.onClick())
    const url = new URLSearchParams(screen.getByTestId('search').textContent ?? '')
    expect([url.get('date'), url.get('plan')]).toEqual(['2026-12-21', 'me,4'])
  })

  it('„Ansehen“ adds the copied plan to a filter that hides it', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg, family])
    vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue({ data: [week[0]], skipped: 0 })
    const success = vi.spyOn(toast, 'success')
    renderPage('/planner?plan=4')
    fireEvent.click(await openMenu())
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.click(dialog.getAllByRole('radio', { name: 'Ich' })[0])
    fireEvent.click(dialog.getByRole('button', { name: 'Kopieren' }))
    await waitFor(() => expect(success).toHaveBeenCalled())
    const [, options] = success.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }]
    act(() => options.action.onClick())
    const url = new URLSearchParams(screen.getByTestId('search').textContent ?? '')
    expect([url.get('date'), url.get('plan')]).toEqual(['2026-12-21', 'me,4'])
  })

  it('closes when the shown week changes underneath it (Back)', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage('/planner?view=month&date=2026-12-16')
    await screen.findByTestId('month-grid')
    fireEvent.click(screen.getByRole('radio', { name: 'Woche' }))
    fireEvent.click(await openMenu())
    await screen.findByRole('dialog', { name: 'Woche kopieren' })
    // The modal dialog hides the rest of the page from the accessibility tree; Back comes from the browser.
    fireEvent.click(screen.getByText('Browser zurück'))
    await screen.findByTestId('month-grid')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is disabled offline, with the hint', async () => {
    network.offline = true
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage()
    const item = await openMenu()
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Kopieren und Slots verwalten ist offline nicht möglich.',
    )
    fireEvent.click(item)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
