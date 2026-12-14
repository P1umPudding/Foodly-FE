// Stubs for backend gaps in REST mode (Alpha, docs/decisions/0003-backend-gap-stubs.md).
// Stub data lives in localStorage under `foodly.stub.`, keyed by real backend ids.
// With VITE_MOCK=1 nothing is stubbed: the mock responder serves everything. Exceptions: the personal note
// and recipe comments have no backend at all, so the mock handler stores them in the stub storage too (myNotes.ts,
// comments.ts; they survive a reload in both modes).

import type { RecipeId, UserId } from './protocol'

// Mirrors the ADR §3 list; extend as further gaps get stubbed.
export type StubFeature = 'sharing' | 'groups' | 'addedAt' | 'myNotes' | 'comments' | 'myUnits' | 'recognizeRecipe'

const USE_MOCKS = import.meta.env.VITE_MOCK === '1'

export const STUBBED: ReadonlySet<StubFeature> = new Set<StubFeature>(
  USE_MOCKS ? [] : ['myNotes', 'comments', 'myUnits', 'recognizeRecipe'],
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
// written meanwhile sit under it. The upload moves them to the real id; a clear (sign-out, „Cache leeren“, user switch)
// drops them, because the temp-id counter starts again at -1 and the next offline recipe would show them.

export const MY_NOTES_KEY = 'myNotes'
// { [recipeId]: RecipeComment[] } (comments.ts). A recipe whose comments were all deleted keeps `[]`, so the mock
// doesn't re-seed it.
export const COMMENTS_KEY = 'comments'
const PER_USER_KEYS = [MY_NOTES_KEY]

const commentIdOf = (value: unknown) => (isRecord(value) && typeof value.id === 'string' ? value.id : null)

// The temp entry wins over one the real id already holds (Dispatcher decision on #452; it shouldn't exist anyway).
// Comments are merged instead: they are several people's.
export function moveTempStubData(userId: UserId, tempId: RecipeId, realId: RecipeId): void {
  for (const key of PER_USER_KEYS) {
    const store = stubStore.read<Record<string, unknown>>(key, {})
    const mine = store[userId]
    if (!isRecord(mine) || !(tempId in mine)) continue
    const { [tempId]: moved, ...rest } = mine
    stubStore.write(key, { ...store, [userId]: { ...rest, [realId]: moved } })
  }

  const comments = stubStore.read<Record<string, unknown>>(COMMENTS_KEY, {})
  const { [tempId]: tempList, ...others } = comments
  if (tempList === undefined) return
  const realList = Array.isArray(others[realId]) ? (others[realId] as unknown[]) : []
  const known = new Set(realList.map(commentIdOf))
  const added = Array.isArray(tempList) ? tempList.filter((c) => !known.has(commentIdOf(c))) : []
  stubStore.write(COMMENTS_KEY, { ...others, [realId]: [...realList, ...added] })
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
