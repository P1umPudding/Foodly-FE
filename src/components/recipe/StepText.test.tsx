import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StepText } from './StepText'
import { TimerProvider, useTimers } from '../../timers/TimerProvider'
import { TimerPanelProvider, useTimerPanel } from '../../timers/TimerPanelContext'
import { TimerPanel } from '../../timers/TimerPanel'

const toast = vi.hoisted(() => Object.assign(vi.fn(), { dismiss: vi.fn() }))
vi.mock('@postxl/ui-components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@postxl/ui-components')>()),
  toast,
}))
vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: { Ofen: { id: 'Ofen', svg: null } }, status: 'ready' }),
}))

const STEP = 'Etwa 30 Minuten köcheln, dann im {Ofen} bei 180 °C 1½ Stunden backen'
const LABEL = 'Gulasch · Schritt 3'

// Exposes timers and panel state as text so the tests can assert on them.
// „Start“ stands in for the panel's play button: it resumes the newest timer.
function Probe() {
  const { timers, resume } = useTimers()
  const panel = useTimerPanel()
  const newest = timers[timers.length - 1]
  return (
    <>
      <output data-testid="probe">
        {JSON.stringify({ open: panel?.open, timers: timers.map((t) => [t.label, t.durationMs, t.status]) })}
      </output>
      <output data-testid="probe-remaining">{timers.map((t) => t.remainingMs).join(',')}</output>
      <button type="button" hidden data-testid="probe-start" onClick={() => newest && resume(newest.id)} />
    </>
  )
}

function renderStep() {
  return render(
    <TimerProvider userId={1}>
      <TimerPanelProvider>
        <StepText value={STEP} timerLabel={LABEL} />
        <Probe />
      </TimerPanelProvider>
    </TimerProvider>,
  )
}

const probe = () => JSON.parse(screen.getByTestId('probe').textContent ?? '{}')

beforeEach(() => {
  localStorage.clear()
  toast.mockClear()
})
afterEach(() => vi.useRealTimers())

describe('StepText', () => {
  it('renders tag tokens and one chip per time span', () => {
    renderStep()
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Timer: Etwa 30 Min.',
      'Timer: 1½ Std.',
    ])
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Etwa 30 Min.', '1½ Std.'])
    expect(document.body.textContent).toContain('im Ofen bei 180 °C')
    expect(document.body.textContent).not.toContain('{Ofen}')
  })

  it('creates a named timer, paused at its full duration, that survives a reload paused (#753)', () => {
    vi.useFakeTimers()
    const { unmount } = renderStep()
    fireEvent.click(screen.getByRole('button', { name: 'Timer: Etwa 30 Min.' }))
    expect(probe().timers).toEqual([[LABEL, 30 * 60_000, 'paused']])
    // The time does not run.
    act(() => {
      vi.advanceTimersByTime(5 * 60_000)
    })
    expect(screen.getByTestId('probe-remaining').textContent).toBe(String(30 * 60_000))

    unmount()
    renderStep()
    expect(probe().timers).toEqual([[LABEL, 30 * 60_000, 'paused']])
    expect(screen.getByTestId('probe-remaining').textContent).toBe(String(30 * 60_000))
  })

  it('creates the timer and opens the panel with one click, without a toast', () => {
    renderStep()
    const chip = screen.getByRole('button', { name: 'Timer: Etwa 30 Min.' })
    fireEvent.click(chip)
    expect(probe()).toEqual({ open: true, timers: [[LABEL, 30 * 60_000, 'paused']] })
    expect(toast).not.toHaveBeenCalled()

    // A second click only opens the panel again: no second timer for the same span, paused or running.
    fireEvent.click(chip)
    expect(probe()).toEqual({ open: true, timers: [[LABEL, 30 * 60_000, 'paused']] })
    fireEvent.click(screen.getByTestId('probe-start'))
    fireEvent.click(chip)
    expect(probe()).toEqual({ open: true, timers: [[LABEL, 30 * 60_000, 'running']] })

    // A different span of the same step is its own timer.
    fireEvent.click(screen.getByRole('button', { name: 'Timer: 1½ Std.' }))
    expect(probe().timers).toHaveLength(2)
  })

  it('still creates the timer where no panel exists', () => {
    render(
      <TimerProvider userId={1}>
        <StepText value={STEP} timerLabel={LABEL} />
        <Probe />
      </TimerProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Timer: Etwa 30 Min.' }))
    expect(probe()).toEqual({ timers: [[LABEL, 30 * 60_000, 'paused']] })
  })

  it('scales the chip with the step text in cook mode', () => {
    render(
      <TimerProvider userId={1}>
        <StepText value={STEP} timerLabel={LABEL} variant="cook" />
      </TimerProvider>,
    )
    const chip = screen.getByRole('button', { name: 'Timer: Etwa 30 Min.' })
    // jsdom has no layout, so the em sizing can only be checked through the classes.
    const classes = [...chip.classList]
    expect(classes).toEqual(expect.arrayContaining(['h-[max(1.3em,1.5rem)]', 'text-[max(0.8em,13px)]']))
    expect(classes).not.toContain('h-6')
    expect(classes).not.toContain('text-sm')
  })

  it('starts a new timer once the old one for the step has run out', () => {
    vi.useFakeTimers()
    renderStep()
    const chip = screen.getByRole('button', { name: 'Timer: Etwa 30 Min.' })
    fireEvent.click(chip)
    // Started (the panel's „Start“), it runs normally and expires at the end.
    fireEvent.click(screen.getByTestId('probe-start'))
    act(() => {
      vi.advanceTimersByTime(30 * 60_000 + 500)
    })
    expect(probe().timers).toEqual([[LABEL, 30 * 60_000, 'expired']])

    fireEvent.click(chip)
    expect(probe().timers).toEqual([
      [LABEL, 30 * 60_000, 'expired'],
      [LABEL, 30 * 60_000, 'paused'],
    ])
  })

  it('keeps the panel open when another chip is pressed', async () => {
    const openStates: Array<boolean | undefined> = []
    function OpenLog() {
      const open = useTimerPanel()?.open
      useEffect(() => {
        openStates.push(open)
      }, [open])
      return null
    }
    render(
      <TooltipProvider>
        <TimerProvider userId={1}>
          <TimerPanelProvider>
            <TimerPanel />
            <StepText value={STEP} timerLabel={LABEL} />
            <OpenLog />
            <Probe />
          </TimerPanelProvider>
        </TimerProvider>
      </TooltipProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Timer: Etwa 30 Min.' }))
    await screen.findByRole('dialog', { name: 'Timer' })
    const other = screen.getByRole('button', { name: 'Timer: 1½ Std.' })
    fireEvent.pointerDown(other)
    fireEvent.click(other)
    // Closed once and reopened would show as [false, true, false, true]: the panel would flicker.
    expect(openStates).toEqual([false, true])
    expect(probe().timers).toHaveLength(2)

    // The panel offers „Start“ for both never-started timers; it starts the one tapped (#753).
    const starts = within(screen.getByRole('dialog', { name: 'Timer' })).getAllByRole('button', { name: 'Start' })
    expect(starts).toHaveLength(2)
    fireEvent.click(starts[0])
    expect(
      probe()
        .timers.map((t: unknown[]) => t[2])
        .sort(),
    ).toEqual(['paused', 'running'])

    // Escape now hands focus to the chip pressed last.
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Timer' }), { key: 'Escape' })
    await waitFor(() => expect(document.activeElement).toBe(other))
  })

  it('gives focus back to the chip when the panel it opened closes', async () => {
    render(
      <TooltipProvider>
        <TimerProvider userId={1}>
          <TimerPanelProvider>
            <TimerPanel />
            <StepText value={STEP} timerLabel={LABEL} />
          </TimerPanelProvider>
        </TimerProvider>
      </TooltipProvider>,
    )
    const chip = screen.getByRole('button', { name: 'Timer: Etwa 30 Min.' })
    fireEvent.click(chip)
    const panel = await screen.findByRole('dialog', { name: 'Timer' })
    fireEvent.keyDown(panel, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Timer' })).toBeNull()
    // Radix restores focus a tick after unmounting the panel.
    await waitFor(() => expect(document.activeElement).toBe(chip))
  })
})
