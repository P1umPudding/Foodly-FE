// The planner page against the API (REST, the test default), with foodly spied on (#664).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import type { Group, MealPlanEntry } from '../api/protocol'
import { setViewport } from '../test/viewport'
import { Planner } from './Planner'

vi.mock('../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
}))

const wg: Group = { id: 4, name: 'WG', owner: 1, members: [2] }
const family: Group = { id: 5, name: 'Familie', owner: 2, members: [1] }

const entry = (over: Partial<MealPlanEntry> & Pick<MealPlanEntry, 'id' | 'date' | 'meal'>): MealPlanEntry => ({
  groupId: null,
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
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Planner', () => {
  it('shows this week’s entries per day and meal', async () => {
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage()
    await screen.findByTestId('week-grid')
    expect(todayMark()?.textContent).toBe('Mi 16.12.')
    expect(list).toHaveBeenCalledWith({ from: '2026-12-14', to: '2026-12-20' })
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('14.–20. Dez.')
    expect(within(cell('Mo 14.12., Abend')).getByRole('link', { name: 'Pfannkuchen' }).getAttribute('href')).toBe(
      '/recipes/3',
    )
    within(cell('Mi 16.12., Mittag')).getByText('Reste')
    within(cell('Mi 16.12., Abend')).getByText('Kein Zugriff')
    await within(cell('Mi 16.12., Abend')).findByRole('img', { name: 'Gruppe WG' })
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

  it('keeps the month view disabled until P4', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([])
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage()
    await screen.findByText('Noch nichts geplant')
    const month = screen.getByRole('radio', { name: 'Monat' })
    expect(month.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(month)
    expect(search()).toBe('')
  })

  it('filters by plan in the FE and keeps the filter in the URL', async () => {
    const list = vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage()
    await screen.findByRole('link', { name: 'Pfannkuchen' })

    fireEvent.click(await screen.findByRole('radio', { name: 'Ich' }))
    expect(search()).toBe('?view=week&date=2026-12-16&plan=me')
    expect(screen.queryByText('Kein Zugriff')).toBeNull()
    screen.getByText('Reste')

    fireEvent.click(screen.getByRole('radio', { name: 'WG' }))
    expect(search()).toBe('?view=week&date=2026-12-16&plan=4')
    screen.getByText('Kein Zugriff')
    expect(screen.queryByText('Reste')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Pfannkuchen' })).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: 'Alle' }))
    expect(search()).toBe('?view=week&date=2026-12-16')
    // One request for every filter.
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('moves the groups into a menu when there is more than one', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg, family])
    renderPage('/planner?plan=5')
    const trigger = await screen.findByRole('button', { name: 'Gruppe: Familie' })
    expect(screen.queryByRole('radio', { name: 'WG' })).toBeNull()
    expect(await screen.findByText('Noch nichts geplant')).toBeTruthy()
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'WG' }))
    expect(search()).toBe('?view=week&date=2026-12-16&plan=4')
    screen.getByText('Kein Zugriff')
  })

  it('shows every plan for a group the user isn’t in', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([wg])
    renderPage('/planner?plan=77')
    await screen.findByRole('link', { name: 'Pfannkuchen' })
    expect(screen.getByRole('radio', { name: 'Alle' }).getAttribute('aria-checked')).toBe('true')
  })

  it('falls back to every plan when the groups fail to load', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue(week)
    vi.spyOn(foodly, 'listGroups').mockRejectedValue(new Error('down'))
    renderPage('/planner?plan=4')
    await screen.findByRole('link', { name: 'Pfannkuchen' })
    screen.getByText('Reste')
  })

  it('keeps the week for a month link until the month view exists, and „Heute“ on today’s week replaces', async () => {
    vi.spyOn(foodly.mealPlan, 'list').mockResolvedValue([])
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage('/planner?view=month&date=2026-12-16')
    await screen.findByText('Noch nichts geplant')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('14.–20. Dez.')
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
    await waitFor(() => expect(todayMark()?.textContent).toBe('Do 17.12.'))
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
