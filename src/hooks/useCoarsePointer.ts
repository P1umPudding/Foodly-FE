import { useSyncExternalStore } from 'react'

// Touch devices: the primary pointer is coarse. CSS counterpart: the `touch:` variant in styles.css; change both
// together (touchFocus.test.ts).
export const TOUCH_QUERY = '(pointer: coarse)'

let touchQuery: MediaQueryList | null = null
const query = () => (touchQuery ??= window.matchMedia(TOUCH_QUERY))

function subscribe(onChange: () => void) {
  const mql = query()
  mql.addEventListener('change', onChange)
  return () => mql.removeEventListener('change', onChange)
}

export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribe, () => query().matches)
}
