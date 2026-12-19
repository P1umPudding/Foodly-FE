// jsdom has no layout: every element is 0 × 0, nothing scrolls, nothing intersects. A virtualised list
// (@tanstack/react-virtual) then renders no rows. This gives every element one size, makes scrollTo move scrollTop and
// fire `scroll`, so virtualisation renders in tests (#769). It also records IntersectionObserver targets and stubs
// scrollIntoView for components that load or scroll by those instead (the picker itself goes by the virtual offsets).
import { vi } from 'vitest'

type Restore = () => void

function override<T extends object>(proto: T, prop: string, descriptor: PropertyDescriptor): Restore {
  const before = Object.getOwnPropertyDescriptor(proto, prop)
  Object.defineProperty(proto, prop, { configurable: true, ...descriptor })
  return () => {
    if (before) Object.defineProperty(proto, prop, before)
    else delete (proto as Record<string, unknown>)[prop]
  }
}

export class IntersectionObserverStub {
  static targets = new Set<Element>()
  constructor(readonly callback: IntersectionObserverCallback) {}
  observe = (el: Element) => void IntersectionObserverStub.targets.add(el)
  unobserve = (el: Element) => void IntersectionObserverStub.targets.delete(el)
  disconnect = () => {}
  takeRecords = () => []
}

// Call in a test (or beforeEach) and the returned restore in afterEach.
export function stubLayout({ width = 344, height = 420 } = {}) {
  const scrollTops = new WeakMap<Element, number>()
  const scrollTo = vi.fn(function (this: Element, ...args: [ScrollToOptions?] | [number, number]) {
    const top = typeof args[0] === 'object' ? args[0]?.top : args[1]
    if (top === undefined) return
    scrollTops.set(this, top)
    this.dispatchEvent(new Event('scroll'))
  })
  const scrollIntoView = vi.fn()
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, width, height, right: width, bottom: height, toJSON: () => ({}) })
  const restores: Restore[] = [
    override(HTMLElement.prototype, 'offsetWidth', { get: () => width }),
    override(HTMLElement.prototype, 'offsetHeight', { get: () => height }),
    override(Element.prototype, 'clientWidth', { get: () => width }),
    override(Element.prototype, 'clientHeight', { get: () => height }),
    // A scroller's content is as tall as its first child says (a virtual list sets that height); without it the
    // virtualiser clamps every scroll to 0.
    override(Element.prototype, 'scrollHeight', {
      get(this: Element) {
        return Math.max(height, parseFloat((this.firstElementChild as HTMLElement | null)?.style.height ?? '') || 0)
      },
    }),
    override(Element.prototype, 'getBoundingClientRect', { value: rect }),
    override(Element.prototype, 'scrollTop', {
      get(this: Element) {
        return scrollTops.get(this) ?? 0
      },
      set(this: Element, top: number) {
        scrollTops.set(this, top)
      },
    }),
    override(Element.prototype, 'scrollTo', { value: scrollTo }),
    override(Element.prototype, 'scrollIntoView', { value: scrollIntoView }),
    override(globalThis, 'IntersectionObserver', { value: IntersectionObserverStub, writable: true }),
  ]
  return {
    scrollTo,
    scrollIntoView,
    restore: () => {
      restores.reverse().forEach((r) => r())
      IntersectionObserverStub.targets.clear()
    },
  }
}
