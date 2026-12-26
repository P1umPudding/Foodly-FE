// „Woche kopieren …“ (#670, #852) against the API with foodly spied on: plan, target plan and week, empty source, offline.
import { createRef } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import type { Group, MealPlanEntry, MealSlot } from '../../api/protocol'
import { mealSlots } from '../../test/mealSlots'
import { setViewport } from '../../test/viewport'
import { ADDED_HINT, CopyWeekDialog, EMPTY_HINT, SAME_WEEK_HINT } from './CopyWeekDialog'
import type { PlanTarget } from '../../planner/urlState'

vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
}))
const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../../hooks/useOffline', () => ({ useOffline: () => network.offline }))

const wg: Group = { id: 4, name: 'WG', owner: 1, members: [2] }
const entry = (id: number, groupId: number | null): MealPlanEntry => ({
  id,
  groupId,
  date: '2026-12-16',
  slotId: 2,
  meal: 'lunch',
  position: 0,
  servings: null,
  text: 'Reste',
  createdBy: 1,
  recipe: null,
})

// „Snack“ exists in both plans, written differently; „Brunch“ only in the personal one.
const slot = (id: number, groupId: number | null, name: string): MealSlot => ({ ...mealSlots[0], id, groupId, name })
const slots = [...mealSlots, slot(90, null, 'Snack'), slot(91, null, 'Brunch'), slot(92, 4, 'SNACK')]
const inSlot = (id: number, slotId: number | null) => ({ ...entry(id, null), slotId })

function renderDialog(entries: MealPlanEntry[], plan: PlanTarget = 'me', allSlots = slots) {
  const onCopied = vi.fn()
  render(
    <MemoryRouter useTransitions={false}>
      <TooltipProvider>
        <CopyWeekDialog
          open
          weekStart={new Date(2026, 11, 14)}
          entries={entries}
          slots={allSlots}
          groups={[wg]}
          plan={plan}
          returnFocusTo={createRef()}
          onClose={vi.fn()}
          onCopied={onCopied}
        />
      </TooltipProvider>
    </MemoryRouter>,
  )
  return onCopied
}

const plans = (label: 'Plan' | 'Zielplan') => within(screen.getAllByRole('group', { name: label })[0])
const pickPlan = (label: 'Plan' | 'Zielplan', name: string) =>
  fireEvent.click(plans(label).getByRole('radio', { name }))
const checked = (label: 'Plan' | 'Zielplan', name: string) =>
  plans(label).getByRole('radio', { name }).getAttribute('aria-checked')
const copyButton = () => screen.getByRole('button', { name: 'Kopieren' }) as HTMLButtonElement

beforeEach(() => {
  network.offline = false
  setViewport(1200)
})
afterEach(() => vi.restoreAllMocks())

describe('CopyWeekDialog', () => {
  it('copies the plan’s week to next week by default and says entries are added', async () => {
    const result = { data: [entry(9, null)], skipped: 0 }
    const copy = vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue(result)
    const onCopied = renderDialog([entry(1, null)])
    screen.getByText(ADDED_HINT)
    expect(checked('Plan', 'Ich')).toBe('true')
    expect(checked('Zielplan', 'Ich')).toBe('true')
    expect(screen.getByRole('radio', { name: 'Nächste Woche' }).getAttribute('aria-checked')).toBe('true')
    screen.getByText('Mo 21.12. – So 27.12.')
    fireEvent.click(copyButton())
    await waitFor(() => expect(onCopied).toHaveBeenCalledWith(result, new Date(2026, 11, 21), 'me'))
    expect(copy).toHaveBeenCalledWith({ from: '2026-12-14', to: '2026-12-20', targetFrom: '2026-12-21' })
  })

  it('copies a group’s week into a week picked by date, from its Monday', async () => {
    const copy = vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue({ data: [], skipped: 0 })
    renderDialog([entry(1, 4)], 4)
    fireEvent.click(screen.getByRole('radio', { name: 'Andere Woche' }))
    // The shown week is no target.
    expect((screen.getByRole('button', { name: /^Mi 16\.12\./ }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /^Mi 30\.12\./ }))
    screen.getByText('Mo 28.12. – So 03.01.')
    fireEvent.click(copyButton())
    await waitFor(() =>
      expect(copy).toHaveBeenCalledWith({ groupId: 4, from: '2026-12-14', to: '2026-12-20', targetFrom: '2026-12-28' }),
    )
  })

  it('disables „Kopieren“ for a plan with nothing in this week, and says why', () => {
    const copy = vi.spyOn(foodly.mealPlan, 'copy')
    // Something is planned for the WG, nothing for oneself.
    renderDialog([entry(1, 4)], 'me')
    expect(copyButton().getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(copyButton().getAttribute('aria-describedby') ?? '')?.textContent).toBe(EMPTY_HINT)
    fireEvent.click(copyButton())
    expect(copy).not.toHaveBeenCalled()
    pickPlan('Plan', 'WG')
    expect(copyButton().hasAttribute('aria-disabled')).toBe(false)
    expect(screen.queryByText(EMPTY_HINT)).toBeNull()
  })

  it('blocks copying offline and says why', () => {
    network.offline = true
    const copy = vi.spyOn(foodly.mealPlan, 'copy')
    renderDialog([entry(1, null)])
    expect(copyButton().getAttribute('aria-disabled')).toBe('true')
    screen.getByText('Kopieren ist offline nicht möglich.')
    fireEvent.click(copyButton())
    expect(copy).not.toHaveBeenCalled()
  })

  it('keeps the dialog open with the error when the copy fails', async () => {
    vi.spyOn(foodly.mealPlan, 'copy').mockRejectedValue(new Error('Server kaputt'))
    const onCopied = renderDialog([entry(1, null)])
    fireEvent.click(copyButton())
    await screen.findByRole('alert')
    expect(onCopied).not.toHaveBeenCalled()
    screen.getByRole('dialog', { name: 'Woche kopieren' })
  })

  it('copies into another plan’s slots of the same name and says what becomes an „Überlegung“', async () => {
    const result = { data: [], skipped: 0 }
    const copy = vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue(result)
    // Mittag and Snack have a slot in the WG; the one without a slot stays without.
    const onCopied = renderDialog([inSlot(1, 2), inSlot(2, 90), inSlot(3, 91), inSlot(4, 91), inSlot(5, null)])
    expect(screen.queryByText(/ohne passenden Slot/)).toBeNull()
    pickPlan('Zielplan', 'WG')
    expect(checked('Plan', 'Ich')).toBe('true')
    screen.getByText('2 Einträge ohne passenden Slot werden Überlegungen.')
    fireEvent.click(screen.getByRole('button', { name: 'Weiter' }))
    await waitFor(() => expect(copyButton().hasAttribute('aria-disabled')).toBe(false))
    expect(copy).not.toHaveBeenCalled()
    fireEvent.click(copyButton())
    await waitFor(() => expect(onCopied).toHaveBeenCalledWith(result, new Date(2026, 11, 21), 4))
    expect(copy).toHaveBeenCalledWith({
      from: '2026-12-14',
      to: '2026-12-20',
      targetFrom: '2026-12-21',
      target: { groupId: 4 },
      assignments: [
        { entryId: 1, date: '2026-12-23', slotId: 42 },
        { entryId: 2, date: '2026-12-23', slotId: 92 },
        { entryId: 3, date: '2026-12-23', slotId: null },
        { entryId: 4, date: '2026-12-23', slotId: null },
        { entryId: 5, date: '2026-12-23', slotId: null },
      ],
    })
  })

  it('copies at once, without assignments, when both plans have the same slot names', async () => {
    const copy = vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue({ data: [], skipped: 0 })
    renderDialog([{ ...entry(1, 4), slotId: 42 }], 4, mealSlots)
    expect(checked('Zielplan', 'WG')).toBe('true')
    pickPlan('Zielplan', 'Ich')
    expect(screen.queryByText(/ohne passenden Slot/)).toBeNull()
    fireEvent.click(copyButton())
    await waitFor(() =>
      expect(copy).toHaveBeenCalledWith({
        groupId: 4,
        from: '2026-12-14',
        to: '2026-12-20',
        targetFrom: '2026-12-21',
        target: { groupId: null },
      }),
    )
  })

  it('follows the copied plan until another target is picked', () => {
    renderDialog([entry(1, null), entry(2, 4)])
    pickPlan('Plan', 'WG')
    expect(checked('Zielplan', 'WG')).toBe('true')
    pickPlan('Zielplan', 'Ich')
    expect(checked('Plan', 'WG')).toBe('true')
    expect(checked('Zielplan', 'Ich')).toBe('true')
  })

  it('allows the shown week in another plan, and says why not in the same one', async () => {
    const copy = vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue({ data: [], skipped: 0 })
    renderDialog([entry(1, null)], 'me', mealSlots)
    pickPlan('Zielplan', 'WG')
    fireEvent.click(screen.getByRole('radio', { name: 'Andere Woche' }))
    fireEvent.click(screen.getByRole('button', { name: /^Mi 16\.12\./ }))
    pickPlan('Zielplan', 'Ich')
    expect(document.getElementById(copyButton().getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      SAME_WEEK_HINT,
    )
    fireEvent.click(copyButton())
    expect(copy).not.toHaveBeenCalled()
    pickPlan('Zielplan', 'WG')
    expect(screen.queryByText(SAME_WEEK_HINT)).toBeNull()
    fireEvent.click(copyButton())
    await waitFor(() =>
      expect(copy).toHaveBeenCalledWith(expect.objectContaining({ from: '2026-12-14', targetFrom: '2026-12-14' })),
    )
  })
})
