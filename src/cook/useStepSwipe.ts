// Swiping through the steps in cook mode (#780): left = next, right = previous. Touch and pen only, the mouse pages
// with the buttons and ←/→ (dragging it selects text). Pointer events, no library; the step area has
// `touch-action: pan-y pinch-zoom`, so the browser keeps vertical scrolling and pinch-zoom and cancels the gesture
// (pointercancel) when it takes over. Like the lightbox (src/components/recipe/Lightbox.tsx).
import { useRef, type MouseEvent, type PointerEvent } from 'react'

// A swipe: at least this far sideways, and clearly more sideways than up or down.
export const SWIPE_MIN_PX = 50
const SWIPE_RATIO = 1.5
// A click this long after a swipe belongs to it (a browser that still makes one from the touch).
const SWALLOW_MS = 400

interface Gesture {
  id: number
  x: number
  y: number
  // Started while a layer (timer panel, note) was open: the touch only closes it, it never pages.
  blocked: boolean
}

export function useStepSwipe({ onSwipe, blocked }: { onSwipe: (direction: 1 | -1) => void; blocked: () => boolean }) {
  const gesture = useRef<Gesture | null>(null)
  const swallowUntil = useRef(0)

  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      // A new touch: the click it makes is its own, not the last swipe's.
      swallowUntil.current = 0
      if (e.pointerType === 'mouse') return
      // A second finger: a pinch, not a swipe.
      if (!e.isPrimary) {
        gesture.current = null
        return
      }
      gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, blocked: blocked() }
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const g = gesture.current
      gesture.current = null
      if (!g || g.id !== e.pointerId || g.blocked) return
      const dx = e.clientX - g.x
      const dy = e.clientY - g.y
      if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) <= SWIPE_RATIO * Math.abs(dy)) return
      // A long press that selected text in the step and then moved: the selection, not a page turn.
      const selection = window.getSelection()
      if (selection?.toString() && e.currentTarget.contains(selection.anchorNode)) return
      swallowUntil.current = Date.now() + SWALLOW_MS
      onSwipe(dx < 0 ? 1 : -1)
    },
    onPointerCancel() {
      gesture.current = null
    },
    // The tap a swipe may still produce must not start a timer chip or page via „Danach“. Keyboard and screen
    // readers click with detail 0: always through.
    onClickCapture(e: MouseEvent<HTMLElement>) {
      if (e.detail === 0 || Date.now() > swallowUntil.current) return
      swallowUntil.current = 0
      e.preventDefault()
      e.stopPropagation()
    },
  }
}
