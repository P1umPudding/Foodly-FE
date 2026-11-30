// Reorder a list by dragging a grip (#184). The rows are the children of the grip's <ul>, in `ids` order. While
// dragging, `order` is a live preview; on release `onDrop` gets the new order once, and only if it changed.
//
// No pointer capture: the preview re-renders the list and React moves the dragged <li> (and its grip) in the DOM,
// which drops a capture. The listeners sit on window instead, from press to release.
//
// Near the top or bottom edge the page scrolls along (#380), every frame while the pointer stays there, and the
// target follows the scroll even without a pointer move.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { autoScrollStep, visibleBand } from '../lib/autoScroll'
import { dropIndex, moveCategoryTo } from '../lib/moveCategory'

type Drag<T> = { id: T; order: T[] }

const sameOrder = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((v, k) => v === b[k])

export function useGripReorder<T extends string | number>(ids: readonly T[], onDrop: (next: T[], moved: T) => void) {
  const [drag, setDrag] = useState<Drag<T> | null>(null)
  const onDropRef = useRef(onDrop)
  useLayoutEffect(() => {
    onDropRef.current = onDrop
  })
  const stopRef = useRef<(() => void) | null>(null)
  const startKey = useRef<string | null>(null)
  // By content: the caller usually passes a fresh array every render.
  const key = ids.join(',')

  // The list changed under the drag (another tab, a K4 rollback, a delete): the drop would overwrite it.
  useEffect(() => {
    if (startKey.current !== null && startKey.current !== key) stopRef.current?.()
  }, [key])
  useEffect(() => {
    return () => stopRef.current?.()
  }, [])

  const start = (id: T, e: ReactPointerEvent<HTMLElement>) => {
    if (stopRef.current || !e.isPrimary || e.button !== 0) return
    const list = e.currentTarget.closest('ul')
    const from = ids.indexOf(id)
    if (!list || from < 0) return
    e.preventDefault()
    // A row still sliding into place (FLIP) would be measured mid-way.
    for (const row of list.children) row.getAnimations?.().forEach((a) => a.finish())
    // Relative to the list, so a scroll or an alert appearing above it mid-drag doesn't shift the targets.
    const listTop = list.getBoundingClientRect().top
    const midpoints = [...list.children].map((row) => {
      const r = row.getBoundingClientRect()
      return r.top - listTop + r.height / 2
    })
    const initial = [...ids]
    const pointerId = e.pointerId
    let current = initial
    let lastY = e.clientY
    let stopped = false
    let frame = 0

    const retarget = () => {
      const y = lastY - list.getBoundingClientRect().top
      const next = moveCategoryTo(initial, id, dropIndex(midpoints, from, y))
      if (sameOrder(next, current)) return
      current = next
      setDrag({ id, order: next })
    }
    const tick = () => {
      if (stopped) return
      const band = visibleBand()
      const dy = autoScrollStep(lastY, band.top, band.bottom)
      if (dy !== 0) {
        // 'instant': the page's `scroll-behavior: smooth` would queue a smooth scroll per frame.
        window.scrollBy({ top: dy, behavior: 'instant' })
        retarget()
      }
      frame = requestAnimationFrame(tick)
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      lastY = ev.clientY
      retarget()
    }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      stop()
      if (!sameOrder(current, initial)) onDropRef.current(current, id)
    }
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) stop()
    }
    // Captured and claimed, so the Escape that cancels the drag doesn't also close the inline editor or a menu.
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      stop()
    }
    // A release outside the window (alt-tab mid-drag) may never arrive.
    const onBlur = () => stop()
    const stop = () => {
      stopped = true
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onBlur)
      stopRef.current = null
      startKey.current = null
      setDrag(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    stopRef.current = stop
    startKey.current = key
    setDrag({ id, order: initial })
    frame = requestAnimationFrame(tick)
  }

  return {
    order: drag?.order ?? ids,
    draggingId: drag?.id ?? null,
    gripProps: (id: T) => ({ onPointerDown: (e: ReactPointerEvent<HTMLElement>) => start(id, e) }),
  }
}
