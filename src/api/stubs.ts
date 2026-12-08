// Stubs for backend gaps in REST mode (Alpha, docs/decisions/0003-backend-gap-stubs.md).
// Stub data lives in localStorage under `foodly.stub.`, keyed by real backend ids.
// With VITE_MOCK=1 nothing is stubbed: the mock responder serves everything. Exceptions: the personal note
// and recipe comments have no backend at all, so the mock handler stores them in the stub storage too (myNotes.ts,
// comments.ts; they survive a reload in both modes).

import { averageRating } from './views'
import type { Nutrition, Recipe, RecipeId, SortOrder, UserId } from './protocol'

// Mirrors the ADR §3 list; extend as further gaps get stubbed.
export type StubFeature =
  | 'ratings'
  | 'sharing'
  | 'groups'
  | 'addedAt'
  | 'myNotes'
  | 'comments'
  | 'myUnits'
  | 'nutrition'
  | 'recognizeRecipe'

const USE_MOCKS = import.meta.env.VITE_MOCK === '1'

export const STUBBED: ReadonlySet<StubFeature> = new Set<StubFeature>(
  USE_MOCKS ? [] : ['ratings', 'myNotes', 'comments', 'myUnits', 'nutrition', 'recognizeRecipe'],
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

// --- Ratings (Backend #11: ratings are not routed yet, REST `rating[]` is always
// empty). Future endpoint: PUT|DELETE /recipes/{id}/ratings/me
// (docs/backend-questions.md). Stored as { [userId]: { [recipeId]: rating } }.

type RatingStore = Record<string, unknown>

export const RATINGS_KEY = 'ratings'

function myStoredRatings(store: RatingStore): Record<string, unknown> {
  const mine = currentUserId === null ? undefined : store[currentUserId]
  return isRecord(mine) ? mine : {}
}

// Anything but a whole 1–5 star value (hand-edited or older data) counts as unrated.
export function readMyRating(recipeId: RecipeId): number | null {
  if (currentUserId === null) return null
  const value = myStoredRatings(stubStore.read<RatingStore>(RATINGS_KEY, {}))[recipeId]
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5 ? value : null
}

export function writeMyRating(recipeId: RecipeId, rating: number | null): void {
  if (currentUserId === null) throw new Error('Nicht angemeldet')
  const store = stubStore.read<RatingStore>(RATINGS_KEY, {})
  const mine = { ...myStoredRatings(store) }
  if (rating === null) delete mine[recipeId]
  else mine[recipeId] = rating
  stubStore.write(RATINGS_KEY, { ...store, [currentUserId]: mine })
}

// Replaces (not appends) the own entry, so this stays correct once the backend
// starts returning ratings itself.
export function mergeMyRating<R extends Pick<Recipe, 'id' | 'rating'>>(recipe: R): R {
  const user = currentUserId
  const mine = readMyRating(recipe.id)
  if (user === null || mine === null) return recipe
  return { ...recipe, rating: [...recipe.rating.filter((r) => r.user !== user), { user, rating: mine }] }
}

// The server sorts without stub ratings, so a rating sort is redone per page on
// the client. Same key as the mock (averageRating); unrated last in both
// directions. Order across page boundaries stays the server's.
export function sortByRating(recipes: Recipe[], order: SortOrder): Recipe[] {
  const dir = order === 'asc' ? 1 : -1
  return [...recipes].sort((a, b) => {
    const va = averageRating(a)
    const vb = averageRating(b)
    if (va === null && vb === null) return 0
    if (va === null) return 1
    if (vb === null) return -1
    return (va - vb) * dir
  })
}

// --- Imported nutrition (#358; the backend doesn't know `Recipe.nutrition` yet). Stored as { [recipeId]: Nutrition },
// not per user: it belongs to the recipe. Lost with the browser's storage until the backend takes it.

const NUTRITION_KEY = 'nutrition'
const NUTRITION_FIELDS = ['kcal', 'fat', 'carbs', 'protein', 'sugar', 'fiber', 'salt'] as const
const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

function asNutrition(value: unknown): Nutrition | null {
  if (!isRecord(value)) return null
  if (!isAmount(value.kcal) || !isAmount(value.fat) || !isAmount(value.carbs) || !isAmount(value.protein)) return null
  const nutrition: Record<string, number> = {}
  for (const field of NUTRITION_FIELDS) if (isAmount(value[field])) nutrition[field] = value[field]
  return nutrition as Nutrition
}

export function readStubNutrition(recipeId: RecipeId): Nutrition | null {
  return asNutrition(stubStore.read<Record<string, unknown>>(NUTRITION_KEY, {})[recipeId])
}

export function writeStubNutrition(recipeId: RecipeId, nutrition: Nutrition): void {
  stubStore.write(NUTRITION_KEY, {
    ...stubStore.read<Record<string, unknown>>(NUTRITION_KEY, {}),
    [recipeId]: nutrition,
  })
}

// Values from the server win once it sends them.
export function mergeStubNutrition<R extends Pick<Recipe, 'id' | 'nutrition'>>(recipe: R): R {
  if (recipe.nutrition != null) return recipe
  const stored = readStubNutrition(recipe.id)
  return stored === null ? recipe : { ...recipe, nutrition: stored }
}

// --- Recipes created offline (#452). Until the upload they only have a negative temp id, so rating, note and comments
// written meanwhile sit under it. The upload moves them to the real id; a clear (sign-out, „Cache leeren“, user switch)
// drops them, because the temp-id counter starts again at -1 and the next offline recipe would show them.

export const MY_NOTES_KEY = 'myNotes'
export const COMMENTS_KEY = 'comments'
const PER_USER_KEYS = [RATINGS_KEY, MY_NOTES_KEY]

const commentIdOf = (value: unknown) => (isRecord(value) && typeof value.id === 'string' ? value.id : null)

// `overwrite`: the temp entry wins over one the real id already holds (the move at upload). A late re-run, after a
// write that was already in flight, only fills gaps so it can't undo a newer write under the real id.
export function moveTempStubData(
  userId: UserId,
  tempId: RecipeId,
  realId: RecipeId,
  { overwrite }: { overwrite: boolean },
): void {
  for (const key of PER_USER_KEYS) {
    const store = stubStore.read<Record<string, unknown>>(key, {})
    const mine = store[userId]
    if (!isRecord(mine) || !(tempId in mine)) continue
    const { [tempId]: moved, ...rest } = mine
    const next = overwrite || !(realId in rest) ? { ...rest, [realId]: moved } : rest
    stubStore.write(key, { ...store, [userId]: next })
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
