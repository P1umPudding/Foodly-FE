// The note on a recipe created offline (#452): until the upload it has only a temp id the server doesn't know, so the
// note waits in the stub storage and the upload sends it (takeTempNoteAndComments). Every other note lives on the
// server. Own module so src/api/index.ts can load it on demand.

import { MY_NOTES_KEY, isRecord, stubStore, stubUserId } from './stubs'
import type { RecipeId } from './protocol'

export const MY_NOTE_MAX = 5000

// { [userId]: { [recipeId]: text } }. Empty or whitespace-only removes the entry.
export function readTempNote(recipeId: RecipeId): string {
  const user = stubUserId()
  const mine = user === null ? undefined : stubStore.read<Record<string, unknown>>(MY_NOTES_KEY, {})[user]
  const value = isRecord(mine) ? mine[recipeId] : undefined
  return typeof value === 'string' ? value : ''
}

export function writeTempNote(recipeId: RecipeId, text: string): void {
  const user = stubUserId()
  if (user === null) throw new Error('Nicht angemeldet')
  const store = stubStore.read<Record<string, unknown>>(MY_NOTES_KEY, {})
  const stored = store[user]
  const mine = isRecord(stored) ? { ...stored } : {}
  const trimmed = text.trim()
  if (trimmed === '') delete mine[recipeId]
  else mine[recipeId] = trimmed.slice(0, MY_NOTE_MAX)
  stubStore.write(MY_NOTES_KEY, { ...store, [user]: mine })
}
