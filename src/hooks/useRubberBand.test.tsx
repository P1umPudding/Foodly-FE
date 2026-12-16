import { createPortal } from 'react-dom'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RUBBER_BAND_MAX, SNAP_BACK_MS, SNAP_BACK_REDUCED_MS, useRubberBand } from './useRubberBand'

function Content({ enabled = true }: { enabled?: boolean }) {
  const ref = useRubberBand<HTMLElement>(enabled)
  return (
    <main ref={ref} data-testid="content">
      <p data-testid="text">text</p>
      <div data-testid="filters" className="overflow-x-auto">
        <span data-testid="chip">chip</span>
      </div>
      <div data-testid="scroller" style={{ overflowY: 'auto' }}>
        <span data-testid="inner">inner</span>
      </div>
      <div data-testid="grip" style={{ touchAction: 'none' }} />
      <div data-no-rubber-band>
        <span data-testid="opted-out">opted out</span>
      </div>
      {/* Like a sheet or dialog: rendered from inside the page, portalled to <body>. */}
      {createPortal(
        <div role="dialog" data-testid="sheet">
          sheet
        </div>,
        document.body,
      )}
    </main>
  )
}

function setScroll({ y, height = 2000, viewport = 800 }: { y: number; height?: number; viewport?: number }) {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: y })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: viewport })
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: height })
}

const point = (clientY: number, clientX = 100) => ({ clientX, clientY })
const content = () => screen.getByTestId('content')

function drag(target: Element, ys: number[], { end = true, x = 100 } = {}) {
  fireEvent.touchStart(target, { touches: [point(ys[0], x)] })
  for (const y of ys.slice(1)) fireEvent.touchMove(target, { touches: [point(y, x)] })
  if (end) fireEvent.touchEnd(target, { touches: [] })
}

const translate = () => content().style.transform

beforeEach(() => {
  vi.useFakeTimers()
  setScroll({ y: 0 })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useRubberBand', () => {
  it('moves the content when pulled down at the top, with resistance and a cap', () => {
    render(<Content />)
    drag(screen.getByTestId('text'), [100, 110, 210], { end: false })
    expect(translate()).toBe('translateY(35px)')
    fireEvent.touchMove(screen.getByTestId('text'), { touches: [point(1000)] })
    expect(translate()).toBe(`translateY(${RUBBER_BAND_MAX}px)`)
  })

  it('springs back on release and leaves no transform behind', () => {
    render(<Content />)
    drag(screen.getByTestId('text'), [100, 110, 210])
    expect(content().style.transition).toBe(`transform ${SNAP_BACK_MS}ms ease-out`)
    expect(translate()).toBe('translateY(0px)')
    fireEvent.transitionEnd(content())
    expect(translate()).toBe('')
    expect(content().style.transition).toBe('')
  })

  it('clears the transform even when transitionend never fires', () => {
    render(<Content />)
    drag(screen.getByTestId('text'), [100, 110, 210])
    vi.advanceTimersByTime(SNAP_BACK_MS + 100)
    expect(translate()).toBe('')
  })

  it('springs back faster with reduced motion', () => {
    const real = window.matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation((q) =>
      q === '(prefers-reduced-motion: reduce)' ? ({ matches: true } as MediaQueryList) : real(q),
    )
    render(<Content />)
    drag(screen.getByTestId('text'), [100, 110, 210])
    expect(content().style.transition).toBe(`transform ${SNAP_BACK_REDUCED_MS}ms ease-out`)
  })

  it('moves the content up when pulled up at the bottom', () => {
    setScroll({ y: 1200 })
    render(<Content />)
    drag(screen.getByTestId('text'), [500, 490, 390], { end: false })
    expect(translate()).toBe('translateY(-35px)')
  })

  it('does nothing mid-page', () => {
    setScroll({ y: 600 })
    render(<Content />)
    drag(screen.getByTestId('text'), [100, 110, 300], { end: false })
    expect(translate()).toBe('')
    drag(screen.getByTestId('text'), [500, 490, 300], { end: false })
    expect(translate()).toBe('')
  })

  it('starts once a scroll that began mid-page reaches the edge', () => {
    setScroll({ y: 50 })
    render(<Content />)
    const text = screen.getByTestId('text')
    drag(text, [100, 120, 150], { end: false })
    expect(translate()).toBe('')
    setScroll({ y: 0 })
    fireEvent.touchMove(text, { touches: [point(160)] })
    fireEvent.touchMove(text, { touches: [point(260)] })
    expect(translate()).toBe('translateY(35px)')
  })

  it('springs back when the page leaves the edge during the pull', () => {
    render(<Content />)
    const text = screen.getByTestId('text')
    drag(text, [100, 110, 210], { end: false })
    setScroll({ y: 20 })
    fireEvent.touchMove(text, { touches: [point(200)] })
    expect(translate()).toBe('translateY(0px)')
    expect(content().style.transition).not.toBe('')
  })

  it('ignores horizontal swipes, also on a horizontal scroller', () => {
    render(<Content />)
    const chip = screen.getByTestId('chip')
    fireEvent.touchStart(chip, { touches: [point(100, 100)] })
    fireEvent.touchMove(chip, { touches: [point(105, 160)] })
    fireEvent.touchMove(chip, { touches: [point(200, 170)] })
    expect(translate()).toBe('')
  })

  it('still pulls when a vertical drag starts on a horizontal scroller', () => {
    render(<Content />)
    drag(screen.getByTestId('chip'), [100, 110, 210], { end: false })
    expect(translate()).toBe('translateY(35px)')
  })

  it('leaves two-finger gestures alone and springs back when a second finger joins', () => {
    render(<Content />)
    const text = screen.getByTestId('text')
    fireEvent.touchStart(text, { touches: [point(100), point(300)] })
    fireEvent.touchMove(text, { touches: [point(200), point(400)] })
    expect(translate()).toBe('')
    fireEvent.touchEnd(text, { touches: [] })

    drag(text, [100, 110, 210], { end: false })
    fireEvent.touchStart(text, { touches: [point(210), point(400)] })
    expect(translate()).toBe('translateY(0px)')
    fireEvent.touchMove(text, { touches: [point(300)] })
    expect(translate()).toBe('translateY(0px)')
  })

  it.each([
    ['an inner scroller', 'inner'],
    ['a touch-action: none target', 'grip'],
    ['an opted-out element', 'opted-out'],
  ])('ignores a touch in %s', (_, id) => {
    render(<Content />)
    const scroller = screen.getByTestId('scroller')
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 500 })
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 100 })
    drag(screen.getByTestId(id), [100, 110, 210], { end: false })
    expect(translate()).toBe('')
  })

  it('is inactive when disabled (desktop)', () => {
    render(<Content enabled={false} />)
    drag(screen.getByTestId('text'), [100, 110, 210], { end: false })
    expect(translate()).toBe('')
  })

  it('ignores a touch in a portalled sheet or dialog', () => {
    render(<Content />)
    drag(screen.getByTestId('sheet'), [100, 110, 210], { end: false })
    expect(translate()).toBe('')
  })

  it('springs back when another handler takes the touch', () => {
    render(<Content />)
    const text = screen.getByTestId('text')
    drag(text, [100, 110, 210], { end: false })
    const move = new TouchEvent('touchmove', { bubbles: true, cancelable: true })
    Object.defineProperty(move, 'touches', { value: [point(250)] })
    move.preventDefault()
    text.dispatchEvent(move)
    expect(translate()).toBe('translateY(0px)')
    fireEvent.touchMove(text, { touches: [point(300)] })
    expect(translate()).toBe('translateY(0px)')
  })

  it('still releases when the touched node was removed mid-pull', () => {
    render(<Content />)
    const text = screen.getByTestId('text')
    drag(text, [100, 110, 210], { end: false })
    text.remove()
    fireEvent.touchMove(text, { touches: [point(310)] })
    expect(translate()).toBe('translateY(70px)')
    fireEvent.touchEnd(text, { touches: [] })
    expect(translate()).toBe('translateY(0px)')
  })

  it('handles each event once although it reaches both the touched node and the content', () => {
    render(<Content />)
    const text = screen.getByTestId('text')
    drag(text, [100, 110, 210], { end: false })
    fireEvent.touchEnd(text, { touches: [] })
    fireEvent.transitionEnd(content())
    drag(text, [100, 110, 210], { end: false })
    expect(translate()).toBe('translateY(35px)')
  })

  it('catches the content mid spring-back without a jump', () => {
    render(<Content />)
    const text = screen.getByTestId('text')
    drag(text, [100, 110, 210])
    // Where the animation has got to (jsdom doesn't animate).
    content().style.transform = 'translateY(20px)'
    fireEvent.touchStart(text, { touches: [point(300)] })
    expect(translate()).toBe('translateY(20px)')
    expect(content().style.transition).toBe('')
    fireEvent.touchMove(text, { touches: [point(310)] })
    expect(parseFloat(/translateY\((.+)px\)/.exec(translate())![1])).toBeCloseTo(23.5)
  })

  it('removes its transform and listeners on unmount', () => {
    const { unmount } = render(<Content />)
    const main = content()
    drag(screen.getByTestId('text'), [100, 110, 210], { end: false })
    unmount()
    expect(main.style.transform).toBe('')
  })
})
