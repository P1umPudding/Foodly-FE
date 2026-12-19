// How „Tag einfügen“ and the `#` list insert a tag (#759): „als Symbol“ `{X}` or „als Wort“ `{!X}`. One choice per
// device, shared by every field and the keyboard bar; a tag without an icon always goes in as `{X}`.
import { useSyncExternalStore } from 'react'

export type TagInsertMode = 'symbol' | 'word'

const KEY = 'foodly.editor.tagInsertMode'
const listeners = new Set<() => void>()
// Where storage is blocked, the choice lasts until the page reloads.
let unstored: TagInsertMode = 'symbol'

const parse = (raw: string | null): TagInsertMode => (raw === 'word' ? 'word' : 'symbol')

export function getTagInsertMode(): TagInsertMode {
  try {
    return parse(localStorage.getItem(KEY))
  } catch {
    return unstored
  }
}

export function setTagInsertMode(mode: TagInsertMode): void {
  unstored = mode
  try {
    localStorage.setItem(KEY, mode)
  } catch {
    // Blocked: `unstored` holds it.
  }
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useTagInsertMode(): TagInsertMode {
  return useSyncExternalStore(subscribe, getTagInsertMode)
}
