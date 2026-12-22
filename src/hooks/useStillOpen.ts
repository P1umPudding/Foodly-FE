import { useEffect, useRef, type RefObject } from 'react'

// Whether a dialog is still there when its request settles: browser Back takes it away even mid-request, and a failure
// then needs a toast to be seen.
export function useStillOpen(open: boolean): RefObject<boolean> {
  const stillOpen = useRef(open)
  useEffect(() => {
    stillOpen.current = open
    return () => {
      stillOpen.current = false
    }
  }, [open])
  return stillOpen
}
