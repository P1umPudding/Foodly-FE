import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TimerForm } from './TimerForm'
import { useTimers } from './TimerProvider'

vi.mock('./TimerProvider', () => ({ useTimers: vi.fn() }))

function renderForm() {
  const add = vi.fn()
  vi.mocked(useTimers).mockReturnValue({ add } as unknown as ReturnType<typeof useTimers>)
  render(<TimerForm />)
  return { add, form: screen.getByRole('form', { name: 'Neuer Timer' }) }
}

const wheel = (name: string) => screen.getByRole('spinbutton', { name })
const shown = () => ['Stunden', 'Minuten', 'Sekunden'].map((n) => wheel(n).getAttribute('aria-valuenow')).join(':')
const startButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Starten' })

describe('TimerForm', () => {
  it('has three wheels with their ranges, 00:05:00 by default', () => {
    renderForm()
    expect(shown()).toBe('0:5:0')
    expect(wheel('Stunden').getAttribute('aria-valuemax')).toBe('99')
    expect(wheel('Minuten').getAttribute('aria-valuemax')).toBe('59')
    expect(wheel('Sekunden').getAttribute('aria-valuemax')).toBe('59')
    expect(screen.queryByRole('textbox', { name: 'Dauer' })).toBeNull()
  })

  it('sets the wheels from a preset without starting a timer', () => {
    const { add } = renderForm()
    for (const [min, expected] of [
      ['10 min', '0:10:0'],
      ['15 min', '0:15:0'],
      ['30 min', '0:30:0'],
      ['5 min', '0:5:0'],
    ]) {
      fireEvent.click(screen.getByRole('button', { name: min }))
      expect(shown()).toBe(expected)
    }
    expect(add).not.toHaveBeenCalled()
  })

  it('starts a timer with exactly the set duration and name, then resets', () => {
    const { add } = renderForm()
    const name = screen.getByRole<HTMLInputElement>('textbox', { name: 'Timer-Name' })
    fireEvent.change(name, { target: { value: ' Nudeln ' } })
    fireEvent.keyDown(wheel('Stunden'), { key: 'ArrowUp' })
    fireEvent.keyDown(wheel('Minuten'), { key: 'PageUp' })
    fireEvent.keyDown(wheel('Sekunden'), { key: 'ArrowDown' })
    fireEvent.click(startButton())
    // Without `paused`: a timer from „Neuer Timer“ starts right away, unlike a recipe's time chip (#753).
    expect(add).toHaveBeenCalledWith({ label: 'Nudeln', durationMs: (3600 + 15 * 60 + 59) * 1000 })
    expect(shown()).toBe('0:5:0')
    expect(name.value).toBe('')
  })

  it('disables Starten at 00:00:00 and ignores a submit there', () => {
    const { add, form } = renderForm()
    for (let i = 0; i < 5; i++) fireEvent.keyDown(wheel('Minuten'), { key: 'ArrowDown' })
    expect(shown()).toBe('0:0:0')
    expect(startButton().disabled).toBe(true)
    fireEvent.submit(form)
    expect(add).not.toHaveBeenCalled()
  })

  it('does not start a timer on Enter in a wheel text field', () => {
    const { add } = renderForm()
    fireEvent.keyDown(wheel('Sekunden'), { key: 'Enter' })
    const input = screen.getByRole('textbox', { name: 'Sekunden eingeben' })
    fireEvent.change(input, { target: { value: '30' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(shown()).toBe('0:5:30')
    expect(add).not.toHaveBeenCalled()
  })

  it('keeps Starten enabled while a field is open at 00:00:00, so the typed value can still start', () => {
    const { add } = renderForm()
    fireEvent.keyDown(wheel('Minuten'), { key: 'Enter' })
    const minutes = screen.getByRole('textbox', { name: 'Minuten eingeben' })
    fireEvent.change(minutes, { target: { value: '0' } })
    fireEvent.keyDown(minutes, { key: 'Enter' })
    expect(startButton().disabled).toBe(true)
    fireEvent.keyDown(wheel('Sekunden'), { key: 'Enter' })
    expect(startButton().disabled).toBe(false)
    const seconds = screen.getByRole('textbox', { name: 'Sekunden eingeben' })
    fireEvent.change(seconds, { target: { value: '5' } })
    fireEvent.blur(seconds)
    fireEvent.click(startButton())
    expect(add).toHaveBeenCalledWith({ label: '', durationMs: 5000 })
  })
})
