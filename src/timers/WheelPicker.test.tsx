import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { WheelPicker } from './WheelPicker'

beforeAll(() => {
  // jsdom has no pointer capture.
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function Harness({ initial = 5, max = 59, wrap = true }: { initial?: number; max?: number; wrap?: boolean }) {
  const [value, setValue] = useState(initial)
  return <WheelPicker label="Minuten" value={value} onChange={setValue} max={max} wrap={wrap} />
}

const wheel = () => screen.getByRole('spinbutton', { name: 'Minuten' })
const now = () => wheel().getAttribute('aria-valuenow')

describe('WheelPicker', () => {
  it('is a spinbutton with range, value and label', () => {
    render(<Harness />)
    expect(wheel().getAttribute('aria-valuemin')).toBe('0')
    expect(wheel().getAttribute('aria-valuemax')).toBe('59')
    expect(now()).toBe('5')
    expect(wheel().getAttribute('aria-valuetext')).toBe('5 Minuten')
    expect(wheel().textContent).toContain('05')
  })

  it('does not drag a bottom sheet around it (#655)', () => {
    render(<Harness />)
    expect(wheel().closest('[data-vaul-no-drag]')).toBeTruthy()
  })

  it('steps by 1 and 10 with the keys and wraps around 59/00', () => {
    render(<Harness initial={58} />)
    fireEvent.keyDown(wheel(), { key: 'ArrowUp' })
    expect(now()).toBe('59')
    fireEvent.keyDown(wheel(), { key: 'ArrowUp' })
    expect(now()).toBe('0')
    fireEvent.keyDown(wheel(), { key: 'ArrowDown' })
    expect(now()).toBe('59')
    fireEvent.keyDown(wheel(), { key: 'PageUp' })
    expect(now()).toBe('9')
    fireEvent.keyDown(wheel(), { key: 'PageDown' })
    expect(now()).toBe('59')
  })

  it('stops hours at 0 and 99', () => {
    render(<Harness initial={95} max={99} wrap={false} />)
    fireEvent.keyDown(wheel(), { key: 'PageUp' })
    expect(now()).toBe('99')
    for (let i = 0; i < 11; i++) fireEvent.keyDown(wheel(), { key: 'PageDown' })
    fireEvent.keyDown(wheel(), { key: 'ArrowDown' })
    expect(now()).toBe('0')
  })

  it('changes the value with the mouse wheel, one step per notch', () => {
    render(<Harness />)
    fireEvent.wheel(wheel(), { deltaY: 100 })
    expect(now()).toBe('6')
    fireEvent.wheel(wheel(), { deltaY: -100 })
    fireEvent.wheel(wheel(), { deltaY: -100 })
    expect(now()).toBe('4')
  })

  it('adds up small trackpad deltas to one row', () => {
    render(<Harness />)
    fireEvent.wheel(wheel(), { deltaY: 15 })
    fireEvent.wheel(wheel(), { deltaY: 15 })
    expect(now()).toBe('5')
    fireEvent.wheel(wheel(), { deltaY: 15 })
    expect(now()).toBe('6')
  })

  it('snaps a drag to whole rows, upward = larger', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
    render(<Harness />)
    fireEvent.pointerDown(wheel(), { pointerId: 1, button: 0, clientY: 100 })
    fireEvent.pointerMove(wheel(), { pointerId: 1, clientY: 50 })
    expect(now()).toBe('6')
    fireEvent.pointerMove(wheel(), { pointerId: 1, clientY: 15 })
    fireEvent.pointerUp(wheel(), { pointerId: 1, clientY: 15 })
    expect(now()).toBe('7')
  })

  it('opens a text field on a tap on the value; Enter takes a valid value', () => {
    render(<Harness />)
    const middle = screen.getByText('05')
    fireEvent.pointerDown(middle, { pointerId: 1, button: 0, clientY: 60 })
    fireEvent.pointerUp(wheel(), { pointerId: 1, clientY: 60 })
    const input = screen.getByRole('textbox', { name: 'Minuten eingeben' })
    fireEvent.change(input, { target: { value: '42' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(now()).toBe('42')
    expect(document.activeElement).toBe(wheel())
  })

  it('takes the value on blur and counts an empty field as 0', () => {
    render(<Harness />)
    fireEvent.keyDown(wheel(), { key: 'Enter' })
    const input = screen.getByRole('textbox', { name: 'Minuten eingeben' })
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    expect(now()).toBe('0')
  })

  it('drops the edit on Escape', () => {
    render(<Harness />)
    fireEvent.keyDown(wheel(), { key: 'Enter' })
    const input = screen.getByRole('textbox', { name: 'Minuten eingeben' })
    fireEvent.change(input, { target: { value: '30' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(now()).toBe('5')
  })

  it('rejects 60, marks the field and goes back to the previous value', () => {
    vi.useFakeTimers()
    render(<Harness />)
    fireEvent.keyDown(wheel(), { key: 'Enter' })
    const input = screen.getByRole('textbox', { name: 'Minuten eingeben' })
    fireEvent.change(input, { target: { value: '60' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.getAttribute('aria-invalid')).toBe('true')
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(now()).toBe('5')
  })

  it('keeps non-digits and a third digit out of the field', () => {
    render(<Harness />)
    fireEvent.keyDown(wheel(), { key: 'Enter' })
    const input = screen.getByRole('textbox', { name: 'Minuten eingeben' }) as HTMLInputElement
    fireEvent.change(input, { target: { value: '1a' } })
    expect(input.value).toBe('1')
    fireEvent.change(input, { target: { value: '123' } })
    expect(input.value).toBe('12')
  })

  it('steps to a neighbour on a tap on it', () => {
    render(<Harness />)
    fireEvent.pointerDown(screen.getByText('06'), { pointerId: 1, button: 0, clientY: 100 })
    fireEvent.pointerUp(wheel(), { pointerId: 1, clientY: 100 })
    expect(now()).toBe('6')
  })

  it('marks an invalid value on blur and goes back without taking the focus', () => {
    vi.useFakeTimers()
    render(<Harness />)
    fireEvent.keyDown(wheel(), { key: 'Enter' })
    const input = screen.getByRole('textbox', { name: 'Minuten eingeben' })
    fireEvent.change(input, { target: { value: '75' } })
    fireEvent.blur(input)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(now()).toBe('5')
    expect(document.activeElement).not.toBe(wheel())
  })

  it('lets the page scroll when hours are at their limit', () => {
    render(<Harness initial={0} max={99} wrap={false} />)
    const event = new WheelEvent('wheel', { deltaY: -100, cancelable: true })
    wheel().dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(now()).toBe('0')
  })

  it('opens the text field on a click without pointer events (assistive tech)', () => {
    render(<Harness />)
    fireEvent.click(wheel(), { detail: 0 })
    expect(screen.getByRole('textbox', { name: 'Minuten eingeben' })).toBeTruthy()
  })

  it('stops a flick once the value is set from outside', () => {
    vi.useFakeTimers()
    let setOutside: (v: number) => void = () => {}
    function Outer() {
      const [value, setValue] = useState(5)
      setOutside = setValue
      return <WheelPicker label="Minuten" value={value} onChange={setValue} max={59} wrap />
    }
    render(<Outer />)
    // 100 px in 50 ms: a flick. Fake timers also drive Date.now().
    fireEvent.pointerDown(wheel(), { pointerId: 1, button: 0, clientY: 200 })
    vi.advanceTimersByTime(25)
    fireEvent.pointerMove(wheel(), { pointerId: 1, clientY: 150 })
    vi.advanceTimersByTime(25)
    fireEvent.pointerUp(wheel(), { pointerId: 1, clientY: 100 })
    act(() => {
      vi.advanceTimersByTime(80)
    })
    // One dragged row (5 → 6), then the flick keeps going: two ticks of 40 ms ...
    expect(now()).toBe('8')
    act(() => setOutside(10))
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    // ... and stopped at the preset.
    expect(now()).toBe('10')
  })

  it('reads a singular unit for 1', () => {
    render(<Harness initial={1} />)
    expect(wheel().getAttribute('aria-valuetext')).toBe('1 Minute')
  })
})
