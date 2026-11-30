// Rows that change place slide there instead of jumping (FLIP, #382): after each reorder, every row is animated
// from its old position to its new one. Skipped with `prefers-reduced-motion` and where the Web Animations API is
// missing (jsdom). `el.animate` is imperative on purpose: the offset exists only for these 150 ms, it isn't styling.
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { reducedMotion } from '../lib/reducedMotion'

const DURATION = 150

// `keys` is the rows' order (their `data-flip-key`); `skip` is a row that moves by itself (the dragged one).
export function useFlip(
  listRef: RefObject<HTMLElement | null>,
  keys: readonly (string | number)[],
  skip: string | number | null = null,
) {
  const previous = useRef(new Map<string, number>())
  const lastOrder = useRef<string | null>(null)
  const order = keys.join(',')

  // After every render, not only on a new order: the list may mount later (after loading) with the same order, and
  // its first positions are the baseline for the first move.
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) {
      lastOrder.current = null
      previous.current = new Map()
      return
    }
    if (order === lastOrder.current) return
    lastOrder.current = order
    const rows = [...list.children].filter((row): row is HTMLElement => row instanceof HTMLElement)
    // offsetTop: the layout position, unaffected by a running animation's transform and by scrolling. The list is
    // `relative`, so it's measured from the list itself and an alert appearing above it shifts nothing.
    const next = new Map(rows.map((row) => [row.dataset.flipKey ?? '', row.offsetTop]))
    const before = previous.current
    previous.current = next
    if (reducedMotion()) return

    for (const row of rows) {
      const key = row.dataset.flipKey ?? ''
      const old = before.get(key)
      if (old === undefined || key === String(skip) || typeof row.animate !== 'function') continue
      // Still sliding from an earlier move: continue from where it visibly is.
      const running = row.getAnimations?.() ?? []
      const sliding =
        running.length > 0 ? row.getBoundingClientRect().top - list.getBoundingClientRect().top - row.offsetTop : 0
      running.forEach((a) => a.cancel())
      const dy = old - row.offsetTop + sliding
      if (dy === 0) continue
      row.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], {
        duration: DURATION,
        easing: 'ease-out',
      })
    }
  })
}
