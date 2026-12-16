// The editor's recipe text fields are contenteditable (TagTextField, #570): no `value`, no `change` event. These stand
// in for `fireEvent.change(field, { target: { value } })` and `field.value`.
import { fireEvent } from '@testing-library/react'
import { readValue } from '../components/editor/tagFieldDom'

// Replaces the whole text, as typing would, and puts the caret at its end.
export function typeText(field: HTMLElement, text: string) {
  field.focus()
  field.textContent = text
  const sel = field.ownerDocument.getSelection()
  if (sel && field.lastChild) sel.setBaseAndExtent(field.lastChild, text.length, field.lastChild, text.length)
  fireEvent.input(field)
}

export const fieldText = (field: HTMLElement) => readValue(field)
