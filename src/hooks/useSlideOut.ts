// For dialogs their caller unmounts on close: the bottom sheet slides out first, then the caller hears of it (#655).
// Only for the user's own closing; after a save the caller goes on at once. No wait on the desktop, nor with
// `prefers-reduced-motion`.
import { useEffect, useRef, useState } from 'react'
import { reducedMotion } from '../lib/reducedMotion'
import { useIsDesktop } from './useIsDesktop'

// vaul's transition.
export const SLIDE_OUT_MS = 500

export function useSlideOut(): { leaving: boolean; leave: (then: () => void) => void } {
  const isDesktop = useIsDesktop()
  const [leaving, setLeaving] = useState(false)
  const timer = useRef<number>()
  useEffect(() => {
    return () => window.clearTimeout(timer.current)
  }, [])

  const leave = (then: () => void) => {
    if (isDesktop || reducedMotion()) return then()
    setLeaving(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(then, SLIDE_OUT_MS)
  }
  return { leaving, leave }
}
