// Swiping vaul's bottom sheets in jsdom (#655).
import { fireEvent } from '@testing-library/react'
import { vi } from 'vitest'

// vaul reads the sheet's place from a computed matrix, which jsdom doesn't produce, and leaves the first half second
// after opening to scrolling. Undo with vi.useRealTimers() and vi.restoreAllMocks().
export function stubSwiping() {
  vi.useFakeTimers({ toFake: ['Date'] })
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
    const style = real(el, pseudo)
    const y = /translate3d\(0, (-?[\d.]+)px/.exec((el as HTMLElement).style?.transform ?? '')?.[1]
    return y === undefined
      ? style
      : new Proxy(style, { get: (t, k) => (k === 'transform' ? `matrix(1, 0, 0, 1, 0, ${y})` : Reflect.get(t, k)) })
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 400, width: 390 } as DOMRect)
}

// Slowly down by `dy`. jsdom has no PointerEvent either.
export function swipe(on: Element, dy: number) {
  vi.setSystemTime(Date.now() + 1000)
  const send = (type: string, pageY: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: pageY })
    Object.defineProperty(event, 'pageY', { value: pageY })
    fireEvent(on, event)
  }
  send('pointerdown', 100)
  for (let y = 20; y <= dy; y += 20) send('pointermove', 100 + y)
  vi.setSystemTime(Date.now() + 1000)
  send('pointerup', 100 + dy)
}
