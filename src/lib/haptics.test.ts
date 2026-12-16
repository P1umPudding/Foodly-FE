import { afterEach, describe, expect, it, vi } from 'vitest'
import { tick } from './haptics'

function stubReducedMotion(reduce: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) => ({ matches: reduce && query.includes('reduce'), media: query }) as MediaQueryList,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  delete (navigator as { vibrate?: unknown }).vibrate
})

describe('tick', () => {
  it('vibrates 5 ms where supported', () => {
    const vibrate = vi.fn(() => true)
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    stubReducedMotion(false)
    tick()
    expect(vibrate).toHaveBeenCalledWith(5)
  })

  it('stays still with reduced motion', () => {
    const vibrate = vi.fn(() => true)
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    stubReducedMotion(true)
    tick()
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('does nothing without the API', () => {
    stubReducedMotion(false)
    expect(() => tick()).not.toThrow()
  })
})
