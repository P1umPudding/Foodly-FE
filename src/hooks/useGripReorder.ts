// Reorder a list by dragging a grip (#184, #630). The rows are the children of the grip's <ul>, in `ids` order, stacked
// without gaps. The DOM keeps that order until the drop; the preview is transforms only: the dragged row follows the
// pointer, the rows it has passed make room by its height. After the release it glides into its place, then `onDrop` gets
// the new order once, and only if it changed.
//
// The hook sets each row's offset as `--drag-y`, straight on the element: the dragged one's changes with every frame.
// `rowClass` turns it into a translate and, without `prefers-reduced-motion`, a transition.
//
// Near the top or bottom edge the page scrolls along (#380), or the dialog's scroll region the list is in (#857), every
// frame while the pointer stays there. Row and target follow the scroll even without a pointer move.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { autoScrollStep, visibleBand } from '../lib/autoScroll'
import { dropIndex, moveCategoryTo } from '../lib/moveCategory'
import { reducedMotion } from '../lib/reducedMotion'

// The same as `duration-150` below.
const GLIDE_MS = 150
// How far the pointer has to go before the edge scrolls: merely holding a row that lies there must not move it.
const SCROLL_AFTER = 5
const GLIDE = 'transition-[translate] duration-150 ease-out'

// `settling`: released, on its way into its place.
type Drag<T> = { id: T; settling: boolean }

// The scroll region around the list, if it isn't the page.
function scrollRegion(list: HTMLElement): HTMLElement | null {
  for (let el = list.parentElement; el && el !== document.body; el = el.parentElement)
    if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el
  return null
}

export function useGripReorder<T extends string | number>(ids: readonly T[], onDrop: (next: T[], moved: T) => void) {
  const [drag, setDrag] = useState<Drag<T> | null>(null)
  const onDropRef = useRef(onDrop)
  useLayoutEffect(() => {
    onDropRef.current = onDrop
  })
  const stopRef = useRef<(() => void) | null>(null)
  // The drop of a row that is still gliding into its place.
  const dropRef = useRef<(() => void) | null>(null)
  // Ends that glide at once.
  const settleRef = useRef<(() => void) | null>(null)
  const startKey = useRef<string | null>(null)
  // True while the new order is rendered: the rows already stand where it puts them, so useFlip must not slide them.
  const dropping = useRef(false)
  // The order as last rendered: a drag that starts right after a drop must not take the one before it.
  const idsRef = useRef(ids)
  useLayoutEffect(() => {
    idsRef.current = ids
  })
  // By content: the caller usually passes a fresh array every render.
  const key = ids.join(',')

  // The list changed under the drag or while the row still glides (another tab, a K4 rollback, a delete): the drop would
  // overwrite it, so it is given up.
  useEffect(() => {
    if (startKey.current !== null && startKey.current !== key) stopRef.current?.()
  }, [key])
  useEffect(() => {
    // Leaving the page right after the release: the row was dropped, so the order counts.
    return () => (dropRef.current ?? stopRef.current)?.()
  }, [])

  const start = (id: T, e: ReactPointerEvent<HTMLElement>) => {
    if (!e.isPrimary || e.button !== 0) return
    // The last row still glides into its place: put it there now and start the next drag from the new order.
    settleRef.current?.()
    if (stopRef.current) return
    const list = e.currentTarget.closest('ul')
    const ids = idsRef.current
    const from = ids.indexOf(id)
    if (!list || from < 0) return
    e.preventDefault()
    const rows = [...list.children].filter((row): row is HTMLElement => row instanceof HTMLElement)
    // A row still sliding into place (FLIP) would be measured mid-way.
    for (const row of rows) row.getAnimations?.().forEach((a) => a.finish())
    // Relative to the list, so a scroll or an alert appearing above it mid-drag doesn't shift the targets.
    const listTop = list.getBoundingClientRect().top
    const boxes = rows.map((row) => {
      const r = row.getBoundingClientRect()
      return { top: r.top - listTop, bottom: r.top - listTop + r.height, height: r.height }
    })
    const midpoints = boxes.map((b) => b.top + b.height / 2)
    const own = boxes[from]
    // Half a row past either end: any further would grow the page, and the auto-scroll with it, without end.
    const minOffset = boxes[0].top - own.top - own.height / 2
    const maxOffset = boxes[boxes.length - 1].bottom - own.bottom + own.height / 2
    const region = scrollRegion(list)
    const initial = [...ids]
    const pointerId = e.pointerId
    const startY = e.clientY - listTop
    let to = from
    let lastY = e.clientY
    let moved = false
    let stopped = false
    let frame = 0
    let timer = 0

    const place = (row: HTMLElement, y: number) => row.style.setProperty('--drag-y', `${y}px`)
    const follow = () => {
      const travel = lastY - list.getBoundingClientRect().top - startY
      const offset = Math.max(minOffset, Math.min(maxOffset, travel))
      place(rows[from], offset)
      // A neighbour makes room once the dragged row's leading edge has passed its middle.
      const next = dropIndex(midpoints, from, (offset < 0 ? own.top : own.bottom) + offset)
      if (next === to) return
      to = next
      rows.forEach((row, k) => {
        if (k === from) return
        place(row, k > from && k <= to ? -own.height : k < from && k >= to ? own.height : 0)
      })
    }
    const tick = () => {
      if (stopped) return
      const band = region?.getBoundingClientRect() ?? visibleBand()
      const dy = moved ? autoScrollStep(lastY, band.top, band.bottom) : 0
      // 'instant': the page's `scroll-behavior: smooth` would queue a smooth scroll per frame.
      if (dy !== 0) (region ?? window).scrollBy({ top: dy, behavior: 'instant' })
      // Every frame: the wheel or an alert above the list moves it, too.
      follow()
      frame = requestAnimationFrame(tick)
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      lastY = ev.clientY
      moved ||= Math.abs(lastY - e.clientY) >= SCROLL_AFTER
      follow()
    }
    // Lets the row glide into its place, or back to where it came from.
    const settle = () => {
      release()
      if (reducedMotion()) return land()
      dropRef.current = drop
      settleRef.current = land
      setDrag({ id, settling: true })
      const passed = to > from ? boxes.slice(from + 1, to + 1) : boxes.slice(to, from)
      const height = passed.reduce((sum, b) => sum + b.height, 0)
      place(rows[from], to < from ? -height : height)
      timer = window.setTimeout(land, GLIDE_MS)
    }
    const cancel = () => {
      to = from
      rows.forEach((row) => place(row, 0))
      settle()
    }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      lastY = ev.clientY
      follow()
      settle()
    }
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) cancel()
    }
    // Captured and claimed, so the Escape that cancels the drag doesn't also close the inline editor or a menu.
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      cancel()
    }
    // A release outside the window (alt-tab mid-drag) may never arrive.
    const onBlur = () => cancel()
    // The pointer lets go: nothing follows it any more.
    const release = () => {
      stopped = true
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onBlur)
    }
    const clear = () => {
      window.clearTimeout(timer)
      stopRef.current = null
      dropRef.current = null
      settleRef.current = null
      startKey.current = null
      setDrag(null)
    }
    const resetRows = () => rows.forEach((row) => row.style.removeProperty('--drag-y'))
    const stop = () => {
      release()
      clear()
      resetRows()
    }
    const drop = () => {
      clear()
      if (to !== from) onDropRef.current(moveCategoryTo(initial, id, to), id)
    }
    const land = () => {
      // The new order and the end of the transforms in one frame, or the rows would flash back in between.
      dropping.current = true
      flushSync(drop)
      dropping.current = false
      resetRows()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    stopRef.current = stop
    startKey.current = ids.join(',')
    rows.forEach((row) => place(row, 0))
    setDrag({ id, settling: false })
    frame = requestAnimationFrame(tick)
  }

  const rowClass = (id: T): string | undefined => {
    if (drag === null) return undefined
    const follows = drag.id === id && !drag.settling
    return follows || reducedMotion() ? 'translate-y-(--drag-y)' : `translate-y-(--drag-y) ${GLIDE}`
  }

  return {
    draggingId: drag?.id ?? null,
    dropping,
    rowClass,
    // A row still gliding into its place lands now, for a save right after the drop.
    land: () => settleRef.current?.(),
    gripProps: (id: T) => ({ onPointerDown: (e: ReactPointerEvent<HTMLElement>) => start(id, e) }),
  }
}
