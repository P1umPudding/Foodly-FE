// Moving the focus on (from a button that gets disabled or goes away) must not open the tooltip of the button it
// lands on: nobody points there, and the next Esc would only close the tooltip instead of cook mode (#894).
import type { FocusEvent } from 'react'

let quiet = false

export function focusQuietly(element: HTMLElement | null) {
  quiet = true
  element?.focus()
  quiet = false
}

// For the button's onFocus: Radix skips its own handler once the event is prevented.
export function skipQuietFocus(e: FocusEvent) {
  if (quiet) e.preventDefault()
}
