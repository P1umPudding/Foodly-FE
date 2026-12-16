// Phone rubber band for the page content (#628): the native overscroll effect stays off (#564, it moved header and
// tab bar too), so a pull past the top or bottom moves only the element the ref is on (the shell's <main>), with
// resistance, and springs it back on release. At rest the element has no transform, so it never becomes the
// containing block of fixed descendants. Listeners are passive; portalled overlays never send touches here.
import { useCallback, useRef } from 'react'

export const RUBBER_BAND_RESISTANCE = 0.35
export const RUBBER_BAND_MAX = 80
export const SNAP_BACK_MS = 250
export const SNAP_BACK_REDUCED_MS = 100
// Movement before the gesture counts as horizontal or vertical.
const DIRECTION_SLOP = 6

type Edge = 'top' | 'bottom'

const atTop = () => window.scrollY <= 0
const atBottom = () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1

function scrollsVertically(el: Element, style: CSSStyleDeclaration) {
  return (style.overflowY === 'auto' || style.overflowY === 'scroll') && el.scrollHeight > el.clientHeight
}

// A gesture of its own that doesn't pan the page vertically (grip reorder, wheel picker, avatar cropper).
function ownsTouch(style: CSSStyleDeclaration) {
  const action = style.touchAction
  return !!action && action !== 'auto' && action !== 'manipulation' && !action.includes('pan-y')
}

function excluded(target: EventTarget | null, root: HTMLElement) {
  for (let el = target instanceof Element ? target : null; el && el !== root; el = el.parentElement) {
    if (el instanceof HTMLElement && (el.isContentEditable || el.dataset.noRubberBand !== undefined)) return true
    if (el.matches('input, textarea, select')) return true
    const style = getComputedStyle(el)
    if (scrollsVertically(el, style) || ownsTouch(style)) return true
  }
  return false
}

// Where the content is mid spring-back: the computed transform is a matrix in browsers.
function currentTranslateY(el: HTMLElement) {
  const t = getComputedStyle(el).transform
  const matrix = /^matrix\((?:[^,]+,){5}\s*([-\d.e]+)\)$/.exec(t)
  const translate = /translateY\(([-\d.e]+)px\)/.exec(t)
  return Number(matrix?.[1] ?? translate?.[1] ?? 0)
}

export function useRubberBand<T extends HTMLElement>(enabled: boolean) {
  const detach = useRef<(() => void) | null>(null)
  return useCallback(
    (el: T | null) => {
      detach.current?.()
      detach.current = null
      if (!el || !enabled) return

      const opts: AddEventListenerOptions = { passive: true }
      let offset = 0
      let ignored = false
      let direction: 'vertical' | 'horizontal' | null = null
      let startX = 0
      let startY = 0
      let edge: Edge | null = null
      let anchor = 0
      let settle = 0
      // Touch events go to the node first touched, even once it's removed (an infinite-scroll row replaced under the
      // finger); a detached node no longer bubbles to `el`, so the gesture also listens on that node itself.
      const targets = new Set<EventTarget>()
      let lastEvent: Event | null = null
      const firstSight = (e: Event) => {
        if (e === lastEvent) return false
        lastEvent = e
        return true
      }

      const onSettled = () => {
        clearSettle()
        el.style.transition = ''
        el.style.transform = ''
      }
      const clearSettle = () => {
        window.clearTimeout(settle)
        settle = 0
        el.removeEventListener('transitionend', onSettled)
      }
      const apply = (next: number) => {
        if (settle) {
          clearSettle()
          el.style.transition = ''
        }
        offset = next
        el.style.transform = next === 0 ? '' : `translateY(${next}px)`
      }
      const springBack = () => {
        edge = null
        if (offset === 0) return
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const ms = reduced ? SNAP_BACK_REDUCED_MS : SNAP_BACK_MS
        el.style.transition = `transform ${ms}ms ease-out`
        offset = 0
        el.style.transform = 'translateY(0px)'
        el.addEventListener('transitionend', onSettled)
        // transitionend doesn't fire when the transition is interrupted or skipped.
        settle = window.setTimeout(onSettled, ms + 50)
      }
      // A new touch during the spring-back continues from where the content is now, without a jump.
      const catchSpringBack = () => {
        if (settle) apply(currentTranslateY(el))
      }

      const onStart = (e: TouchEvent) => {
        if (e.target && !targets.has(e.target)) {
          targets.add(e.target)
          e.target.addEventListener('touchmove', onMove as EventListener, opts)
          e.target.addEventListener('touchend', onEnd as EventListener, opts)
          e.target.addEventListener('touchcancel', onEnd as EventListener, opts)
        }
        if (e.touches.length > 1) {
          ignored = true
          springBack()
          return
        }
        catchSpringBack()
        ignored = excluded(e.target, el)
        direction = null
        edge = null
        startX = e.touches[0].clientX
        startY = e.touches[0].clientY
        // Caught mid spring-back: keep pulling from the current offset.
        if (offset !== 0 && !ignored) {
          edge = offset > 0 ? 'top' : 'bottom'
          anchor = startY - offset / RUBBER_BAND_RESISTANCE
          direction = 'vertical'
        } else if (offset !== 0) springBack()
      }

      const onMove = (e: TouchEvent) => {
        if (!firstSight(e) || ignored || e.touches.length !== 1) return
        if (e.defaultPrevented) {
          // Someone else's drag took the touch (e.g. a long-press sort).
          ignored = true
          springBack()
          return
        }
        const { clientX: x, clientY: y } = e.touches[0]
        if (direction === null) {
          const dx = Math.abs(x - startX)
          const dy = Math.abs(y - startY)
          if (Math.max(dx, dy) < DIRECTION_SLOP) return
          direction = dx > dy ? 'horizontal' : 'vertical'
        }
        if (direction === 'horizontal') return

        if (edge !== null && !(edge === 'top' ? atTop() : atBottom())) {
          // The page left the edge under the pull (the finger turned and the browser scrolls, or a page loaded).
          springBack()
          startY = y
          return
        }
        if (edge === null) {
          const pullingDown = y > startY
          if (pullingDown && atTop()) edge = 'top'
          else if (!pullingDown && atBottom()) edge = 'bottom'
          else {
            startY = y
            return
          }
          anchor = y
        }
        const pulled = (y - anchor) * RUBBER_BAND_RESISTANCE
        const next =
          edge === 'top'
            ? Math.min(Math.max(pulled, 0), RUBBER_BAND_MAX)
            : Math.max(Math.min(pulled, 0), -RUBBER_BAND_MAX)
        if (edge === 'top' ? pulled < 0 : pulled > 0) {
          // Back past the anchor: plain scrolling again, until the next pull at an edge.
          edge = null
          startY = y
        }
        apply(next)
      }

      const releaseTargets = () => {
        for (const t of targets) {
          t.removeEventListener('touchmove', onMove as EventListener)
          t.removeEventListener('touchend', onEnd as EventListener)
          t.removeEventListener('touchcancel', onEnd as EventListener)
        }
        targets.clear()
      }

      const onEnd = (e: TouchEvent) => {
        if (!firstSight(e) || e.touches.length > 0) return
        releaseTargets()
        ignored = false
        springBack()
      }

      el.addEventListener('touchstart', onStart, opts)
      el.addEventListener('touchmove', onMove, opts)
      el.addEventListener('touchend', onEnd, opts)
      el.addEventListener('touchcancel', onEnd, opts)
      detach.current = () => {
        el.removeEventListener('touchstart', onStart)
        el.removeEventListener('touchmove', onMove)
        el.removeEventListener('touchend', onEnd)
        el.removeEventListener('touchcancel', onEnd)
        releaseTargets()
        clearSettle()
        el.style.transition = ''
        el.style.transform = ''
      }
    },
    [enabled],
  )
}
