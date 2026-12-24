// Where the focus goes when a dialog, sheet or form opens (#639). With a mouse into the field the user came for. On touch
// that would throw up the on-screen keyboard unasked, so there the container takes it: the focus trap and screen readers
// need it inside. Not for fields the user has just tapped to write in.
import { useEffect, useRef, type RefObject } from 'react'
import { useCoarsePointer } from './useCoarsePointer'

// For Radix's `onOpenAutoFocus`: the dialog itself. Radix dispatches the event on it.
export function focusContainer(e: Event): void {
  e.preventDefault()
  ;(e.target as HTMLElement | null)?.focus()
}

// For Radix's `onOpenAutoFocus`. A string is a selector inside the dialog, for fields that don't forward a ref.
export function useFocusOnOpen(field: RefObject<HTMLElement> | string): (e: Event) => void {
  const touch = useCoarsePointer()
  return (e) => {
    e.preventDefault()
    const container = e.target as HTMLElement | null
    const target = typeof field === 'string' ? container?.querySelector<HTMLElement>(field) : field.current
    ;(touch ? container : (target ?? container))?.focus()
  }
}

// For a form that appears in the page: once, on mount. The container needs `tabIndex={-1}`.
export function useFocusOnMount(field: RefObject<HTMLElement>, container: RefObject<HTMLElement>): void {
  const touch = useCoarsePointer()
  const target = useRef(touch ? container : field)
  useEffect(() => {
    target.current.current?.focus({ preventScroll: true })
  }, [])
}
