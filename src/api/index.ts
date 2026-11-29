import { SocketClient } from './socket'
import { rest, collectPages } from './rest'
import * as session from './auth'
import type { AuthListener, AuthSession, SessionEnd } from './auth'
import type { RecipeComment } from './comments'
import { resetTagIconCache } from './assets'
import { previewToRecipe } from './adapters'
import { isStubbed, mergeMyRating, setStubUser, sortByRating, writeMyRating } from './stubs'
import { assertRating } from './views'
import { afterSave, allPendingSaves, pendingSaveFor } from './pendingSaves'
import { PAGE_SIZE, applyQuery } from '../list/query'
import type {
  CategoryInput,
  CategoryOrderInput,
  CategoryRecipesInput,
  CreateRecipe,
  Group,
  GroupId,
  Ingredient,
  PaginatedRecipes,
  PaginatedResponse,
  Recipe,
  RecipeId,
  RecipePreview,
  RecipeSearchQuery,
  Tag,
  UploadedImage,
  User,
  UserCategory,
  UserCategoryId,
  UserId,
} from './protocol'

const WS_URL = import.meta.env.VITE_WS_URL ?? ''
const USE_MOCKS = import.meta.env.VITE_MOCK === '1'

export const socket = new SocketClient(WS_URL)
export { type SocketStatus } from './socket'

// With VITE_MOCK=1 every request goes to the mock responder; REST mode doesn't load it.
// No WebSocket is opened — that's for the future live editing. Native REST builds load the session first.
export async function bootstrap(): Promise<void> {
  if (!USE_MOCKS) return session.loadSession()
  const { mockRequest } = await import('../mocks')
  socket.useMocks(mockRequest)
}

// Mock mode is always signed in as the mock user (CURRENT_USER_ID in src/mocks, not imported because the
// mocks load lazily). Constant, so session() keeps its identity like the REST snapshot.
const MOCK_SESSION: AuthSession = { userId: 1 }

// The next user must not inherit the last one's stub data or icons that failed with 401. Also on expiry,
// on sign-out in another tab and on a direct switch to another user, which don't go through auth.signOut.
function resetSessionCaches(): void {
  resetTagIconCache()
  setStubUser(null)
}
if (!USE_MOCKS) {
  let cachesFor = session.session()?.userId ?? null
  session.subscribe((current, event) => {
    const userId = current?.userId ?? null
    if (event || userId !== cachesFor) resetSessionCaches()
    cachesFor = userId
  })
}

const auth = {
  session: (): AuthSession | null => (USE_MOCKS ? MOCK_SESSION : session.session()),
  subscribe: (listener: AuthListener): (() => void) => (USE_MOCKS ? () => {} : session.subscribe(listener)),
  sessionEnd: (): SessionEnd | null => (USE_MOCKS ? null : session.sessionEnd()),
  canSignOut: !USE_MOCKS,
  signIn: (email: string, password: string): Promise<AuthSession> =>
    USE_MOCKS ? Promise.resolve(MOCK_SESSION) : session.signIn(email, password),
  signUp: (name: string, email: string, password: string): Promise<AuthSession> =>
    USE_MOCKS ? Promise.resolve(MOCK_SESSION) : session.signUp(name, email, password),
  // Caches go first, so listeners reacting to the sign-out already see them empty (the subscription
  // above resets them once more; harmless).
  signOut: (): Promise<void> => {
    if (USE_MOCKS) return Promise.resolve()
    resetSessionCaches()
    return session.signOut()
  },
}

// Outside `foodly`, which holds only requests (tests spy on all of them).
export const groupsSupported = USE_MOCKS

// Reads and writes go over REST; with VITE_MOCK=1 (opt-in; Skaile preview default)
// everything goes through the socket's mock responder instead.
export const foodly = {
  auth,
  me: (): Promise<User> =>
    USE_MOCKS
      ? socket.request<User>('me')
      : rest.get<User>('/users/me').then(
          (user) => {
            setStubUser(user?.id ?? null)
            return user
          },
          (error: unknown) => {
            setStubUser(null)
            throw error
          },
        ),
  // Unknown ids are simply missing from the result, in any order.
  getUsers: (ids: UserId[]): Promise<User[]> => {
    const unique = [...new Set(ids)]
    if (unique.length === 0) return Promise.resolve([])
    return USE_MOCKS ? socket.request<User[]>('users.get', { ids: unique }) : getUsersInChunks(unique)
  },
  listCategories: (): Promise<UserCategory[]> =>
    USE_MOCKS
      ? socket.request<UserCategory[]>('categories.list')
      : collectPages((page) => rest.get<PaginatedResponse<UserCategory>>(`/categories?page=${page}&limit=100`)),

  createCategory: (input: CategoryInput): Promise<UserCategory> =>
    USE_MOCKS
      ? socket.request<UserCategory>('categories.create', { input })
      : rest.post<UserCategory>('/categories', input),

  updateCategory: (id: UserCategoryId, input: CategoryInput): Promise<UserCategory> =>
    USE_MOCKS
      ? socket.request<UserCategory>('categories.update', { id, input })
      : rest.put<UserCategory>(`/categories/${id}`, input),

  deleteCategory: (id: UserCategoryId): Promise<void> =>
    USE_MOCKS ? socket.request<void>('categories.delete', { id }) : rest.del(`/categories/${id}`),

  setCategoryRecipes: (id: UserCategoryId, recipeIds: RecipeId[]): Promise<UserCategory> =>
    USE_MOCKS
      ? socket.request<UserCategory>('categories.setRecipes', { id, recipeIds })
      : rest.put<UserCategory>(`/categories/${id}/recipes`, { recipeIds } satisfies CategoryRecipesInput),

  // The backend answers the new orders ({ data: [{ id, order }] }); the caller already knows them.
  reorderCategories: (ids: UserCategoryId[]): Promise<void> =>
    USE_MOCKS
      ? socket.request<void>('categories.reorder', { categoryIds: ids })
      : rest.put('/categories/order', { categoryIds: ids } satisfies CategoryOrderInput).then(() => undefined),

  // Reads wait for an editor save still in flight (see pendingSaves.ts).
  searchRecipes: (query: RecipeSearchQuery, page: number): Promise<PaginatedRecipes> =>
    afterSave(allPendingSaves(), () =>
      USE_MOCKS
        ? socket.request<PaginatedRecipes>('recipes.search', { query, page })
        : rest
            .post<PaginatedResponse<RecipePreview>>(
              `/recipes/search?page=${page}&limit=${PAGE_SIZE}`,
              serverQuery(query),
            )
            .then((res) => ({ items: res.data.map(previewToRecipe), cursor: res.cursor ? Number(res.cursor) : null }))
            .then((page) => (isStubbed('ratings') ? withStubRatings(page, query) : page))
            .then((page) => (query.sort?.field === 'updatedAt' ? sortPage(page, query) : page)),
    ),

  getRecipe: (id: RecipeId): Promise<Recipe> =>
    afterSave(pendingSaveFor(id), () =>
      USE_MOCKS
        ? socket.request<Recipe>('recipes.get', { id })
        : rest.get<Recipe>(`/recipes/${id}`).then((r) => (isStubbed('ratings') ? mergeMyRating(r) : r)),
    ),

  // REST branch is a localStorage stub until Backend #11 routes ratings
  // (PUT|DELETE /recipes/{id}/ratings/me); it resolves to the re-merged recipe.
  setMyRating: (id: RecipeId, rating: number): Promise<Recipe> =>
    USE_MOCKS
      ? socket.request<Recipe>('ratings.set', { id, rating })
      : Promise.resolve().then(() => {
          assertRating(rating)
          writeMyRating(id, rating)
          return refetchAfterStubWrite(id)
        }),

  // Private note per user and recipe. No backend endpoint yet: the REST branch is a localStorage stub.
  getMyNote: (id: RecipeId): Promise<string> =>
    USE_MOCKS ? socket.request<string>('myNote.get', { id }) : import('./myNotes').then((m) => m.readMyNote(id)),
  setMyNote: (id: RecipeId, text: string): Promise<void> =>
    USE_MOCKS
      ? socket.request<void>('myNote.set', { id, text })
      : import('./myNotes').then((m) => m.writeMyNote(id, text)),
  // Public comments. No backend endpoint yet (#371): the REST branch is a localStorage stub (comments.ts).
  listComments: (id: RecipeId): Promise<RecipeComment[]> =>
    USE_MOCKS
      ? socket.request<RecipeComment[]>('comments.list', { id })
      : import('./comments').then((m) => m.readComments(id)),
  addComment: (id: RecipeId, text: string): Promise<RecipeComment> =>
    USE_MOCKS
      ? socket.request<RecipeComment>('comments.add', { id, text })
      : import('./comments').then((m) => m.addMyComment(id, text)),
  // `recipeOwner` only feeds the REST stub's permission check; the mock looks the owner up itself.
  deleteComment: (id: RecipeId, commentId: string, recipeOwner: UserId): Promise<void> =>
    USE_MOCKS
      ? socket.request<void>('comments.delete', { id, commentId })
      : import('./comments').then((m) => m.deleteMyComment(id, commentId, recipeOwner)),
  clearMyRating: (id: RecipeId): Promise<Recipe> =>
    USE_MOCKS
      ? socket.request<Recipe>('ratings.clear', { id })
      : Promise.resolve().then(() => {
          writeMyRating(id, null)
          return refetchAfterStubWrite(id)
        }),

  copyRecipe: (id: RecipeId): Promise<Recipe> =>
    USE_MOCKS ? socket.request<Recipe>('recipes.copy', { id }) : rest.post<Recipe>(`/recipes/${id}/copy`),

  deleteRecipe: (id: RecipeId): Promise<void> =>
    USE_MOCKS ? socket.request<void>('recipes.delete', { id }) : rest.del(`/recipes/${id}`),

  listTags: (): Promise<Tag[]> =>
    USE_MOCKS ? socket.request<Tag[]>('tags.list') : rest.get<PaginatedResponse<Tag>>('/tags').then((r) => r.data),

  listIngredients: (): Promise<Ingredient[]> =>
    USE_MOCKS
      ? socket.request<Ingredient[]>('ingredients.list')
      : rest.get<PaginatedResponse<Ingredient>>('/ingredients').then((r) => r.data),

  createRecipe: (input: CreateRecipe): Promise<Recipe> =>
    USE_MOCKS ? socket.request<Recipe>('recipes.create', { input }) : rest.post<Recipe>('/recipes', input),

  updateRecipe: (id: RecipeId, input: CreateRecipe): Promise<Recipe> =>
    USE_MOCKS ? socket.request<Recipe>('recipes.update', { id, input }) : rest.put<Recipe>(`/recipes/${id}`, input),

  // Groups have no backend yet (backend #13, plan.md B12) and creating them is out of scope, so there's no stub:
  // REST has none. The UI checks groupsSupported and shows a "coming soon" placeholder instead.
  listGroups: (): Promise<Group[]> => (USE_MOCKS ? socket.request<Group[]>('groups.list') : Promise.resolve([])),
  // null for an unknown group or one the user isn't in.
  getGroup: (id: GroupId): Promise<Group | null> =>
    USE_MOCKS ? socket.request<Group | null>('groups.get', { id }) : Promise.resolve(null),

  uploadImage: (file: Blob): Promise<UploadedImage> =>
    USE_MOCKS ? socket.request<UploadedImage>('images.upload') : rest.postBinary<UploadedImage>('/images', file),
}

// The backend answers 422 beyond 100 ids or a 2 KB query (100 ids of up to 19 digits stay just under).
// A failed chunk only loses its own users; with one chunk this behaves like a plain call.
const USERS_PER_REQUEST = 100
async function getUsersInChunks(ids: UserId[]): Promise<User[]> {
  const chunks: UserId[][] = []
  for (let i = 0; i < ids.length; i += USERS_PER_REQUEST) chunks.push(ids.slice(i, i + USERS_PER_REQUEST))
  const results = await Promise.allSettled(
    chunks.map((chunk) => rest.get<{ data: User[] }>(`/users?ids=${chunk.join(',')}`)),
  )
  const failed = results.filter((r) => r.status === 'rejected')
  if (failed.length === results.length) throw failed[0].reason
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value.data : []))
}

// The write already landed in localStorage; a failed refetch must not read as
// a failed save.
function refetchAfterStubWrite(id: RecipeId): Promise<Recipe> {
  return foodly.getRecipe(id).catch(() => {
    throw new Error('Gespeichert – die Anzeige aktualisiert sich nach dem Neuladen')
  })
}

// Placeholder until backend #16: the server can't sort by updatedAt, so it gets the query without the sort and the
// page is sorted here. Only within that page, so it's "the newest of page 1", not of all recipes (and later pages
// aren't ordered across pages; only the start page asks, for page 1). Drop once #16 lands.
function serverQuery(query: RecipeSearchQuery): RecipeSearchQuery {
  if (query.sort?.field !== 'updatedAt') return query
  const { sort: _sort, ...rest } = query
  return rest
}

function sortPage(page: PaginatedRecipes, query: RecipeSearchQuery): PaginatedRecipes {
  return { ...page, items: applyQuery(page.items, { sort: query.sort }, null) }
}

function withStubRatings(page: PaginatedRecipes, query: RecipeSearchQuery): PaginatedRecipes {
  const items = page.items.map(mergeMyRating)
  return { ...page, items: query.sort?.field === 'rating' ? sortByRating(items, query.sort.order) : items }
}

export type { PaginatedRecipes } from './protocol'
export type { AuthEvent, AuthListener, AuthSession, SignedOutReason } from './auth'
export { ApiError } from './http'
