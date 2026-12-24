import { render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFlip } from './useFlip'

const ROW = 50

function List({ order, settled = false }: { order: number[]; settled?: boolean }) {
  const ref = useRef<HTMLUListElement>(null)
  const settledRef = useRef(settled)
  settledRef.current = settled
  useFlip(ref, order, settledRef)
  return (
    <ul ref={ref}>
      {order.map((id) => (
        <li key={id} data-flip-key={id}>
          {id}
        </li>
      ))}
    </ul>
  )
}

let animate: ReturnType<typeof vi.fn>

beforeEach(() => {
  // jsdom has no layout and no Web Animations API: each row sits at its index × 50 px.
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return this.parentElement ? [...this.parentElement.children].indexOf(this) * ROW : 0
  })
  animate = vi.fn()
  Object.assign(HTMLElement.prototype, { animate, getAnimations: () => [] })
})

afterEach(() => {
  const proto = HTMLElement.prototype as Partial<HTMLElement>
  delete proto.animate
  delete proto.getAnimations
  vi.restoreAllMocks()
})

const reduceMotion = (reduce: boolean) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: reduce && query.includes('reduce'),
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  )

describe('useFlip', () => {
  it('slides the rows that changed place from their old position, 150 ms, not on the first render', () => {
    reduceMotion(false)
    const { rerender } = render(<List order={[1, 2, 3]} />)
    expect(animate).not.toHaveBeenCalled()

    rerender(<List order={[2, 1, 3]} />)
    expect(animate).toHaveBeenCalledTimes(2)
    const [keyframes, options] = animate.mock.calls[0] as [Keyframe[], KeyframeAnimationOptions]
    // Row 2 moved up by one row: it starts 50 px lower.
    expect(keyframes[0]).toEqual({ transform: 'translateY(50px)' })
    expect(options).toMatchObject({ duration: 150 })
    expect(animate.mock.calls[1][0][0]).toEqual({ transform: 'translateY(-50px)' })
  })

  it('slides nothing for an order whose rows already stand there, but the next one again', () => {
    reduceMotion(false)
    const { rerender } = render(<List order={[1, 2, 3]} />)
    rerender(<List order={[2, 1, 3]} settled />)
    expect(animate).not.toHaveBeenCalled()
    rerender(<List order={[1, 2, 3]} />)
    expect(animate).toHaveBeenCalledTimes(2)
  })

  it('continues a row that is still sliding from where it visibly is', () => {
    reduceMotion(false)
    const { rerender, container } = render(<List order={[1, 2, 3]} />)
    const row1 = container.querySelector<HTMLElement>('[data-flip-key="1"]')!
    // Row 1 is mid-slide, drawn 20 px below its layout position: after the reorder that's 50 + 20.
    const cancel = vi.fn()
    row1.getAnimations = () => [{ cancel } as unknown as Animation]
    vi.spyOn(row1, 'getBoundingClientRect').mockReturnValue({ top: 70 } as DOMRect)
    rerender(<List order={[2, 1, 3]} />)
    expect(cancel).toHaveBeenCalled()
    const call = animate.mock.calls.find((_, k) => animate.mock.contexts[k] === row1)!
    // From the old position (0) plus the 20 px it was still off, to the new one (50).
    expect(call[0][0]).toEqual({ transform: 'translateY(-30px)' })
  })

  it('sets no transition with prefers-reduced-motion', () => {
    reduceMotion(true)
    const { rerender } = render(<List order={[1, 2, 3]} />)
    rerender(<List order={[3, 2, 1]} />)
    expect(animate).not.toHaveBeenCalled()
  })
})
