// The text field that „Tag einfügen“ in the keyboard bar works on (#642): on touch, a focused TagTextField registers
// itself here and leaves on blur. Fields without tags never register, so the bar stays away from them.
import { useSyncExternalStore } from 'react'

export type TagInsertTarget = {
  // Inserts `{name}` at the field's last caret; false when the name can't become a tag.
  insert: (name: string) => boolean
  // Gives the focus back to the field, caret behind the insert; false when the field is gone.
  refocus: () => boolean
}

let current: TagInsertTarget | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())

export function registerTagInsertTarget(target: TagInsertTarget): () => void {
  current = target
  emit()
  return () => {
    if (current !== target) return
    current = null
    emit()
  }
}

export function useTagInsertTarget(): TagInsertTarget | null {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => current,
  )
}
