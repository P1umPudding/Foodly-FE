// „Woche kopieren …“ (#670) against the API with foodly spied on: plan, target week, empty source, offline.
import { createRef } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import type { Group, MealPlanEntry } from '../../api/protocol'
import { setViewport } from '../../test/viewport'
import { ADDED_HINT, CopyWeekDialog, EMPTY_HINT } from './CopyWeekDialog'
import type { PlanTarget } from '../../planner/urlState'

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

function renderDialog(entries: MealPlanEntry[], plan: PlanTarget = 'me') {
  const onCopied = vi.fn()
  render(
    <MemoryRouter useTransitions={false}>
      <TooltipProvider>
        <CopyWeekDialog
          open
          weekStart={new Date(2026, 11, 14)}
          entries={entries}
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
    expect(screen.getByRole('radio', { name: 'Ich' }).getAttribute('aria-checked')).toBe('true')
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
    fireEvent.click(screen.getByRole('radio', { name: 'WG' }))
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
})
