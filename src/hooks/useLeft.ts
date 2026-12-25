import { useEffect, useRef, type RefObject } from 'react'

// `current` is true once the component is gone: an answer that comes back later must not take the user somewhere else.
export function useLeft(): RefObject<boolean> {
  const left = useRef(false)
  useEffect(() => {
    // StrictMode mounts twice.
    left.current = false
    return () => {
      left.current = true
    }
  }, [])
  return left
}
