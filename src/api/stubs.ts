// Stubs for backend gaps in REST mode (Alpha, docs/decisions/0003-backend-gap-stubs.md).
// Stub data lives in localStorage under `foodly.stub.`, keyed by real backend ids.
// With VITE_MOCK=1 nothing is stubbed: the mock responder serves everything. Exception in both modes: the note and
// comments on a recipe created offline wait here until its upload (see below).

import type { RecipeId, UserId } from './protocol'

// Mirrors the ADR §3 list; extend as further gaps get stubbed.
export type StubFeature = 'sharing' | 'groups' | 'addedAt' | 'recognizeRecipe' | 'mealPlan'

const USE_MOCKS = import.meta.env.VITE_MOCK === '1'

export const STUBBED: ReadonlySet<StubFeature> = new Set<StubFeature>(
  // 'mealPlan': the planer until Backend #658 (mealPlanStub.ts).
  USE_MOCKS ? [] : ['recognizeRecipe', 'mealPlan'],
)

export function isStubbed(feature: StubFeature): boolean {
  return STUBBED.has(feature)
}

const PREFIX = 'foodly.stub.'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Stores are JSON objects. Corrupt JSON, a non-object value or a blocked
// localStorage reads as `fallback`: stub data is disposable Alpha state, never
// worth an error screen. Callers still validate the values inside.
export const stubStore = {
  read<T extends Record<string, unknown>>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(PREFIX + key)
      const parsed: unknown = raw === null ? null : JSON.parse(raw)
      return isRecord(parsed) ? (parsed as T) : fallback
    } catch {
      return fallback
    }
  },
  // Quota/blocked-storage errors surface as a readable German message in the UI.
  write(key: string, value: unknown): void {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value))
    } catch {
      throw new Error('Konnte nicht im Browser gespeichert werden')
    }
  },
}

// `me` otherwise only lives in React (CatalogProvider), but stubs must stay in
// src/api (ADR §1), so foodly.me() records the id here. CatalogProvider renders
// nothing before me() settles, so recipe reads always see it in the app.
let currentUserId: UserId | null = null

export function setStubUser(id: UserId | null): void {
  currentUserId = id
}

export function stubUserId(): UserId | null {
  return currentUserId
}

// --- Recipes created offline (#452). Until the upload they only have a negative temp id, so note and comments
// written meanwhile sit under it. The upload sends them to the server (takeTempNoteAndComments, index.ts, #478); a clear
// (sign-out, „Cache leeren“, user switch) drops them, because the temp-id counter starts again at -1 and the next
// offline recipe would show them.

// { [userId]: { [recipeId]: text } } (myNotes.ts)
export const MY_NOTES_KEY = 'myNotes'
// { [recipeId]: RecipeComment[] } (comments.ts)
export const COMMENTS_KEY = 'comments'
const PER_USER_KEYS = [MY_NOTES_KEY]

// Removes the user's note and all comments kept under the temp id and returns them, oldest comment first.
export function takeTempNoteAndComments(userId: UserId, tempId: RecipeId): { note: string; comments: string[] } {
  const notes = stubStore.read<Record<string, unknown>>(MY_NOTES_KEY, {})
  const mine = notes[userId]
  let note = ''
  if (isRecord(mine) && tempId in mine) {
    const { [tempId]: stored, ...rest } = mine
    if (typeof stored === 'string') note = stored
    stubStore.write(MY_NOTES_KEY, { ...notes, [userId]: rest })
  }

  const all = stubStore.read<Record<string, unknown>>(COMMENTS_KEY, {})
  const { [tempId]: list, ...others } = all
  if (list === undefined) return { note, comments: [] }
  stubStore.write(COMMENTS_KEY, others)
  const comments = (Array.isArray(list) ? list : [])
    .filter((c): c is { text: string; createdAt: string } => isRecord(c) && typeof c.text === 'string')
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .map((c) => c.text)
  return { note, comments }
}

// Every user's: the comments aren't kept per user, and the store may hold another user's leftovers.
export function dropTempStubData(): void {
  const isTempKey = (key: string) => Number(key) < 0
  const withoutTemp = (record: Record<string, unknown>) => {
    const kept = Object.entries(record).filter(([key]) => !isTempKey(key))
    return kept.length === Object.keys(record).length ? null : Object.fromEntries(kept)
  }

  for (const key of PER_USER_KEYS) {
    const store = stubStore.read<Record<string, unknown>>(key, {})
    let changed = false
    const next = Object.fromEntries(
      Object.entries(store).map(([user, mine]) => {
        const cleaned = isRecord(mine) ? withoutTemp(mine) : null
        if (cleaned) changed = true
        return [user, cleaned ?? mine]
      }),
    )
    if (changed) stubStore.write(key, next)
  }

  const comments = withoutTemp(stubStore.read<Record<string, unknown>>(COMMENTS_KEY, {}))
  if (comments) stubStore.write(COMMENTS_KEY, comments)
}
