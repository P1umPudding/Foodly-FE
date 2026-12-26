import { SocketClient } from './socket'
import { rest, collectPages, type Tagged } from './rest'
import * as session from './auth'
import type { AuthListener, AuthSession, SessionEnd } from './auth'
import type { RecipeComment } from './comments'
import { imageType, recipeImageSrc, registerMockUserImage, resetTagIconCache } from './assets'
import { clearUserStorage } from './userStorage'
import { commentFromWire, previewToRecipe } from './adapters'
import { dropTempStubData, setStubUser, takeTempNoteAndComments } from './stubs'
import { mealPlanRest } from './mealPlan'
import { SHOPPING_UNCHANGED, shoppingRest } from './shopping'
import { adminRest, type AdminPage } from './admin'
import { assertRating, canViewRecipe, membersOf } from './views'
import { findTag, tagKey, tagName } from './tags'
import { ApiError, NetworkError, apiError } from './http'
import { afterSave, allPendingSaves, pendingSaveFor } from './pendingSaves'
import { PAGE_SIZE, applyQuery } from '../list/query'
import {
  cacheRecipe,
  claimOfflineCache,
  clearCachedImages,
  clearOfflineCache,
  enforceOfflineLimits,
  isOffline,
  isRecipePinned,
  listCachedRecipes,
  loadNativeOfflineSettings,
  loadOfflineSettings,
  markReachable,
  offlineEnabled,
  patchCachedRecipe,
  pinCachedRecipe,
  readCachedRecipe,
  readCatalog,
  remeasureCachedRecipe,
  removeCachedRecipe,
  saveOfflineSettings,
  serial,
  storageBreakdown,
  subscribeOffline,
  withOfflineFallback,
  writeCatalog,
  canKeepLists,
  clearKeptLists,
  dropKeptList,
  keepList,
  keepListOverview,
  listsOffline,
  readKeptList,
  readListOverview,
} from './offline'
import { cacheRecipeImages, forgetOfflineImageUrls, offlineImageUrl } from './offline/images'
import { canUpload, readSyncedAt, syncOffline } from './offline/sync'
import { shrinkImage } from './shrinkImage'
import {
  checkAppUpdate,
  fetchAppRelease,
  fetchLatestApp,
  parseServerVersion,
  releaseUrls,
  type AppRelease,
  type AppUpdate,
} from './appRelease'
import { appUrl } from '../lib/shareLink'
import { nativeAppBuild, nativeAppVersion } from '../native/appInfo'
import { liveUpdateState } from '../native/liveUpdate'
import { releaseVersion } from '../buildVersion'
import { onConnectionTypeChange } from '../native/network'
import {
  enqueue,
  applyCategoryOp,
  ensureQueueLoaded,
  isWaitingForCategory,
  withQueuedCategoryOps,
  dismissConflict,
  flushQueue,
  hasPendingOps,
  isTempId,
  latestBase,
  nextTempId,
  onQueueEvent,
  onTempIdResolved,
  pendingRecipeIds,
  queuedTagNames,
  queueConflicts,
  queuedTicks,
  queueState,
  recordConflict,
  rememberStamp,
  resetQueueState,
  resolveRecipeId,
  subscribeConflicts,
  subscribeQueue,
  subscribeTicks,
  tempIdFor,
  type UploadDeps,
} from './offline/queue'
import { queueRating, queueRecipeWrite } from './offline/localWrites'
import { errorStatus, isConflictError, isGoneError, isRemovedError, isStaleError } from './offline/conflicts'
import type {
  AcceptedInvite,
  AdminGroup,
  AdminIngredientText,
  AdminIngredientUsage,
  AdminInvite,
  AdminInviteInput,
  AdminUser,
  AdminUserPatch,
  CategoryInput,
  CategoryMembers,
  CategoryRole,
  CategoryOrderInput,
  CategoryRecipesInput,
  CreateRecipe,
  UpdateRecipe,
  Group,
  GroupId,
  GroupInput,
  Hash,
  ImageRef,
  Ingredient,
  InvitePreview,
  IngredientCategory,
  PaginatedRecipes,
  MyNoteWire,
  PaginatedResponse,
  RecipeCommentWire,
  Recipe,
  RecipeCategoryAccess,
  RecipeId,
  RecipePreview,
  PublicLink,
  PublicCategory,
  PublicRecipe,
  PublicRecipeSource,
  RecipeSyncState,
  RecipeMembers,
  GroupSharesInput,
  RecipeSearchQuery,
  Tag,
  MealPlanCopyInput,
  MealPlanCopyResult,
  MealPlanEntry,
  MealPlanEntryId,
  MealPlanEntryInput,
  MealPlanEntryPatch,
  MealPlanRange,
  MealSlot,
  MealSlotId,
  MealSlotInput,
  MealSlotPatch,
  MealSlotRemoval,
  RecognizedRecipe,
  ShareInvite,
  ShareInviteInput,
  ShareTarget,
  ShoppingItem,
  ShoppingItemId,
  ShoppingItemInput,
  ShoppingItemPatch,
  ShoppingList,
  ShoppingListId,
  ShoppingListInput,
  ShoppingListSummary,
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
// No WebSocket is opened — that's for the future live editing. Native builds load the offline settings first (both
// modes) and, in REST mode, the session, side by side so two slow bridge reads don't add up.
export async function bootstrap(): Promise<void> {
  if (!USE_MOCKS) {
    await Promise.all([session.loadSession(), loadNativeOfflineSettings()])
    return
  }
  const [{ mockRequest }] = await Promise.all([import('../mocks'), loadNativeOfflineSettings()])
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

// Fire-and-forget writes to the offline store, so tests can wait for them (#442): one still running would otherwise
// land in the next test's store after it was emptied.
const backgroundWrites = new Set<Promise<void>>()
const noop = () => {}
function inBackground(write: Promise<unknown>): void {
  const settled: Promise<void> = write.then(noop, noop).finally(() => backgroundWrites.delete(settled))
  backgroundWrites.add(settled)
}

// For tests only (see above). Loops so a background write that starts another is waited for, too.
export async function settleOfflineWrites(): Promise<void> {
  while (backgroundWrites.size) await Promise.all([...backgroundWrites])
  await serial(() => Promise.resolve())
}

// Note and comments of a recipe created offline wait under its temp id (#452) and go to the server once the recipe
// exists there (#478); one that fails to send is lost (the recipe itself is safe). A clear drops them with the offline
// store, whose temp-id counter starts again at -1.
onTempIdResolved((userId, tempId, realId) => {
  const { note, comments } = takeTempNoteAndComments(userId, tempId)
  if (note === '' && comments.length === 0) return
  inBackground(
    (async () => {
      if (note !== '') await live.setMyNote(realId, note).catch(ignore)
      for (const text of comments) await live.addComment(realId, text).catch(ignore)
    })(),
  )
})
function resetOfflineState(): void {
  resetQueueState()
  try {
    dropTempStubData()
  } catch {
    // Blocked storage: nothing to drop then either.
  }
}

if (!USE_MOCKS) {
  let cachesFor = session.session()?.userId ?? null
  // The offline copy outlives an expiry (the same user signs in again), not a sign-out or another user.
  if (cachesFor !== null) inBackground(claimOfflineCache(cachesFor, resetOfflineState).catch(() => {}))
  session.subscribe((current, event) => {
    const userId = current?.userId ?? null
    if (event || userId !== cachesFor) resetSessionCaches()
    if (event?.reason === 'signed-out') inBackground(clearOfflineCache(resetOfflineState).catch(() => {}))
    else if (userId !== null && userId !== cachesFor)
      inBackground(claimOfflineCache(userId, resetOfflineState).catch(() => {}))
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
  // The mock checks the invite code like the backend (src/mocks, `auth.register`) and then stays the mock user.
  signUp: (name: string, email: string, password: string, inviteCode: string): Promise<AuthSession> =>
    USE_MOCKS
      ? socket.request('auth.register', { inviteCode }).then(() => MOCK_SESSION)
      : session.signUp(name, email, password, inviteCode),
  // The mock rejects the current password „falsch“ like the backend (src/mocks, `auth.password`).
  changePassword: (currentPassword: string, newPassword: string): Promise<void> =>
    USE_MOCKS
      ? socket.request('auth.password', { currentPassword }).then(() => undefined)
      : session.changePassword(currentPassword, newPassword),
  // Caches go first, so listeners reacting to the sign-out already see them empty (the subscription
  // above resets them once more; harmless).
  signOut: (): Promise<void> => {
    if (USE_MOCKS) return Promise.resolve()
    resetSessionCaches()
    // Only here, not for a sign-out reported by another tab: that may be an expiry there (auth.ts, onStorage), which
    // keeps the user's data. localStorage is shared, so the tab that signs out clears it for all of them.
    clearUserStorage()
    inBackground(clearOfflineCache(resetOfflineState).catch(() => {}))
    return session.signOut()
  },
}

// The catalogs the offline store keeps, by their name there. With `etag`: null when the server's answer is still that
// one. Every read keeps the ETag beside the data, so the sync after an app start finds it (#626).
type Catalogs = { me: User; tags: Tag[]; ingredients: Ingredient[]; categories: UserCategory[] }

function loadCatalog<K extends keyof Catalogs>(name: K, etag?: string): Promise<Tagged<Catalogs[K]> | null> {
  if (USE_MOCKS) return socket.request<Tagged<Catalogs[K]> | null>('catalog.load', { name, etag })
  return catalogRest[name](etag) as Promise<Tagged<Catalogs[K]> | null>
}

const catalogRest: { [K in keyof Catalogs]: (etag?: string) => Promise<Tagged<Catalogs[K]> | null> } = {
  me: (etag) => rest.getTagged<User>('/users/me', etag),
  tags: (etag) => listAnswer(rest.getTagged<PaginatedResponse<Tag>>('/tags?sort=usage', etag)),
  ingredients: (etag) => listAnswer(rest.getTagged<PaginatedResponse<Ingredient>>('/ingredients', etag)),
  categories: async (etag) => {
    const path = (page: number) => `/categories?page=${page}&limit=100&include=shared`
    const first = await rest.getTagged<PaginatedResponse<UserCategory>>(path(1), etag)
    if (first === null || !first.value.cursor) return listAnswer(Promise.resolve(first))
    // The ETag covers page 1 only, so it says nothing about a longer list.
    const all = await collectPages((page) =>
      page === 1 ? Promise.resolve(first.value) : rest.get<PaginatedResponse<UserCategory>>(path(page)),
    )
    return { value: all, etag: null }
  },
}

async function listAnswer<T>(answer: Promise<Tagged<PaginatedResponse<T>> | null>): Promise<Tagged<T[]> | null> {
  const tagged = await answer
  return tagged && { value: tagged.value.data, etag: tagged.etag }
}

// The plain fetchers without the offline cache; the sync uses them directly.
const live = {
  getRecipe: (id: RecipeId): Promise<Recipe> =>
    USE_MOCKS ? socket.request<Recipe>('recipes.get', { id }) : rest.get<Recipe>(`/recipes/${id}`),
  getSyncState: (): Promise<RecipeSyncState[]> =>
    USE_MOCKS
      ? socket.request<RecipeSyncState[]>('recipes.syncState')
      : rest.get<{ data: RecipeSyncState[] }>('/recipes/sync-state').then((r) => r.data),
  searchRecipes: (query: RecipeSearchQuery, page: number): Promise<PaginatedRecipes> =>
    USE_MOCKS
      ? socket.request<PaginatedRecipes>('recipes.search', { query, page })
      : rest
          .post<PaginatedResponse<RecipePreview>>(`/recipes/search?page=${page}&limit=${PAGE_SIZE}`, query)
          .then((res) => ({
            items: res.data.map(previewToRecipe),
            cursor: res.cursor ? Number(res.cursor) : null,
          })),
  listMyUnits: (): Promise<string[]> =>
    USE_MOCKS
      ? socket.request<string[]>('units.mine')
      : rest.get<PaginatedResponse<string>>('/users/me/units').then((r) => r.data),
  getMyNote: (id: RecipeId): Promise<string> =>
    USE_MOCKS
      ? socket.request<string>('myNote.get', { id })
      : rest.get<MyNoteWire>(`/recipes/${id}/notes/me`).then((r) => r.text),
  setMyNote: (id: RecipeId, text: string): Promise<void> =>
    USE_MOCKS
      ? socket.request<void>('myNote.set', { id, text })
      : rest.put<MyNoteWire>(`/recipes/${id}/notes/me`, { text }).then(noop),
  listComments: (id: RecipeId): Promise<RecipeComment[]> =>
    USE_MOCKS
      ? socket.request<RecipeComment[]>('comments.list', { id })
      : collectPages((page) =>
          rest.get<PaginatedResponse<RecipeCommentWire>>(`/recipes/${id}/comments?page=${page}&limit=100`),
        ).then((list) => list.map(commentFromWire)),
  addComment: (id: RecipeId, text: string): Promise<RecipeComment> =>
    USE_MOCKS
      ? socket.request<RecipeComment>('comments.add', { id, text })
      : rest.post<RecipeCommentWire>(`/recipes/${id}/comments`, { text }).then(commentFromWire),
  deleteComment: (id: RecipeId, commentId: string): Promise<void> =>
    USE_MOCKS
      ? socket.request<void>('comments.delete', { id, commentId })
      : rest.del(`/recipes/${id}/comments/${encodeURIComponent(commentId)}`),
}

// The plain writes; the upload replays queued changes through them.
const liveWrite = {
  createRecipe: (input: CreateRecipe): Promise<Recipe> =>
    USE_MOCKS ? socket.request<Recipe>('recipes.create', { input }) : rest.post<Recipe>('/recipes', input),
  updateRecipe: (id: RecipeId, input: CreateRecipe, baseUpdatedAt?: string): Promise<Recipe> =>
    USE_MOCKS
      ? socket.request<Recipe>('recipes.update', { id, input, ...(baseUpdatedAt !== undefined && { baseUpdatedAt }) })
      : rest.put<Recipe>(`/recipes/${id}`, withBase(input, baseUpdatedAt)),
  deleteRecipe: (id: RecipeId): Promise<void> =>
    USE_MOCKS ? socket.request<void>('recipes.delete', { id }) : rest.del(`/recipes/${id}`),
  // The mock answers the updated recipe, REST only `{ user, rating }` (204 on delete): callers refetch.
  setRating: (id: RecipeId, rating: number | null): Promise<unknown> => sendRating(id, rating),
  addToCategory: (id: UserCategoryId, recipeId: RecipeId): Promise<UserCategory> =>
    USE_MOCKS
      ? socket.request<UserCategory>('categories.addRecipe', { id, recipeId })
      : rest.put<UserCategory>(`/categories/${id}/recipes/${recipeId}`, undefined),
  removeFromCategory: (id: UserCategoryId, recipeId: RecipeId): Promise<void> =>
    USE_MOCKS
      ? socket.request<void>('categories.removeRecipe', { id, recipeId })
      : rest.del(`/categories/${id}/recipes/${recipeId}`),
  // Only for lists that still wait from before #885.
  setCategoryRecipes: (id: UserCategoryId, recipeIds: RecipeId[]): Promise<UserCategory> =>
    USE_MOCKS
      ? socket.request<UserCategory>('categories.setRecipes', { id, recipeIds })
      : rest.put<UserCategory>(`/categories/${id}/recipes`, { recipeIds } satisfies CategoryRecipesInput),
}

const withBase = (input: CreateRecipe, baseUpdatedAt?: string): UpdateRecipe =>
  baseUpdatedAt === undefined ? input : { ...input, baseUpdatedAt }

const uploadDeps: UploadDeps = {
  ...liveWrite,
  checkItem: (listId, itemId, checked) => uploadTick(listId, itemId, checked),
  // The mock responder rejects with a plain Error and no status; „… not found“ is its 404.
  isConflict: USE_MOCKS ? (e) => isConflictError(e) || isMockNotFound(e) : isConflictError,
  isGone: USE_MOCKS ? (e) => isGoneError(e) || isMockNotFound(e) : isGoneError,
  statusOf: USE_MOCKS ? (e) => (isMockNotFound(e) ? 404 : errorStatus(e)) : errorStatus,
}

function isMockNotFound(e: unknown): boolean {
  return e instanceof Error && /not found/i.test(e.message)
}

const currentUserId = () => auth.session()?.userId ?? null
const ignore = () => {}

// With offline mode on, a successful read is written through (awaited, so an immediate offline reopen finds it) and
// a read without network is answered from the cache. Cache failures never break the live answer.
function offlineRead<T>(
  read: () => Promise<T>,
  fromCache: (userId: number) => Promise<T | undefined>,
  toCache: (userId: number, value: T) => Promise<unknown>,
): Promise<T> {
  const userId = currentUserId()
  if (userId === null || !offlineEnabled()) return read()
  return withOfflineFallback(
    () =>
      read().then(async (value) => {
        await toCache(userId, value).catch(ignore)
        return value
      }),
    () => fromCache(userId),
  )
}

// A tag created offline (#568) exists on the server only once the recipe carrying it is uploaded. Until then it is
// added from the waiting changes on every read, so neither a restart nor a sync that rewrites the cached catalog
// loses it.
async function withQueuedTags(tags: Tag[]): Promise<Tag[]> {
  const userId = currentUserId()
  if (userId === null || !offlineEnabled()) return tags
  await ensureQueueLoaded(userId)?.catch(ignore)
  const added: Tag[] = []
  for (const id of queuedTagNames()) if (!findTag([...tags, ...added], id)) added.push({ id, svg: null })
  return added.length > 0 ? [...tags, ...added] : tags
}

const catalogRead = <T>(name: string, read: () => Promise<T>) =>
  offlineRead(
    read,
    (userId) => readCatalog<T>(userId, name),
    (userId, value) => writeCatalog(userId, name, value),
  )

// Asked without an ETag, so there is always an answer.
const taggedCatalogRead = <K extends keyof Catalogs>(name: K): Promise<Catalogs[K]> =>
  offlineRead<Tagged<Catalogs[K]>>(
    () => loadCatalog(name) as Promise<Tagged<Catalogs[K]>>,
    async (userId) => {
      const value = await readCatalog<Catalogs[K]>(userId, name)
      return value === undefined ? undefined : { value, etag: null }
    },
    (userId, { value, etag }) => writeCatalog(userId, name, value, etag),
  ).then((answer) => answer.value)

function sendRating(id: RecipeId, rating: number | null): Promise<unknown> {
  if (USE_MOCKS)
    return rating === null ? socket.request('ratings.clear', { id }) : socket.request('ratings.set', { id, rating })
  return rating === null ? rest.del(`/recipes/${id}/ratings/me`) : rest.put(`/recipes/${id}/ratings/me`, { rating })
}

const limitBytes = () => loadOfflineSettings().limitMb * 1_000_000

// Opening a recipe caches it; images follow in the background and re-measure the entry when they're stored.
async function cacheOpenedRecipe(userId: number, recipe: Recipe): Promise<void> {
  await cacheRecipe(userId, recipe, { opened: true })
  await enforceOfflineLimits(limitBytes())
  inBackground(storeImagesOf(userId, recipe))
}

function storeImagesOf(userId: number, recipe: Recipe): Promise<void> {
  return cacheRecipeImages(recipe)
    .then(() => remeasureCachedRecipe(userId, recipe.id))
    .then(() => enforceOfflineLimits(limitBytes()))
    .catch(ignore)
}

async function cachedSearch(userId: number, query: RecipeSearchQuery, page: number): Promise<PaginatedRecipes> {
  // The cache knows no groups; the group page can't load offline anyway (getGroup has no offline copy).
  if (query.filters?.group !== undefined) throw new Error('Offline nicht verfügbar')
  if (page > 1) return { items: [], cursor: null }
  let recipes = await listCachedRecipes(userId)
  const wanted = query.filters?.categories ?? []
  if (wanted.length) {
    const categories = await withQueuedCategories((await readCatalog<UserCategory[]>(userId, 'categories')) ?? [])
    recipes = recipes.filter((r) => categories.some((c) => wanted.includes(c.id) && c.recipes.includes(r.id)))
  }
  return { items: applyQuery(recipes, query, userId), cursor: null }
}

// Writes keep an existing offline copy current; they never add one.
function updateCached(recipe: Recipe): Recipe {
  const userId = currentUserId()
  if (userId !== null && offlineEnabled())
    inBackground(cacheRecipe(userId, recipe, { onlyIfCached: true }).catch(ignore))
  return recipe
}

async function upload(): Promise<boolean> {
  const userId = currentUserId()
  if (userId === null) return false
  if (await canUpload()) return flushQueue(userId, uploadDeps)
  await uploadTicks()
  return false
}

function alreadyLeft(e: unknown): void {
  if (!(e instanceof ApiError && e.status === 404)) throw e
}

// Image upload, copy and category changes aren't queued (#356): offline they fail with a clear message.
function requireOnline(): void {
  if (isOffline()) throw new Error('Offline nicht möglich')
}

// With offline mode on, a write goes to the queue when there's no network, when the live call fails at the network
// level, or when the recipe (or category) already has changes waiting, so a live call can't overtake them. The
// queued path answers with the local result at once; the upload follows when the settings allow.
async function writeOrQueue<T>(
  {
    recipeIds,
    categoryId,
    signal,
    deletes = false,
  }: { recipeIds: RecipeId[]; categoryId?: UserCategoryId; signal?: AbortSignal; deletes?: boolean },
  live: () => Promise<T>,
  queued: (userId: number) => Promise<T>,
): Promise<T> {
  const userId = currentUserId()
  if (userId === null || !offlineEnabled()) {
    signal?.throwIfAborted()
    return live()
  }
  await ensureQueueLoaded(userId)
  const mustQueue =
    isOffline() ||
    recipeIds.some(isTempId) ||
    hasPendingOps(recipeIds, categoryId) ||
    // In the queue the delete takes them along; overtaken by it, they would come back as conflicts.
    (deletes && recipeIds.some(isWaitingForCategory))
  if (!mustQueue) {
    signal?.throwIfAborted()
    try {
      const value = await live()
      markReachable(true)
      return value
    } catch (e) {
      if (!(e instanceof NetworkError)) throw e
      markReachable(false)
    }
  }
  const value = await queued(userId)
  inBackground(upload().catch(ignore))
  return value
}

// Without network the lists come from the stored catalog, so a write that reached the server has to land there, too.
async function changeStoredCategories(change: (list: UserCategory[]) => UserCategory[]): Promise<void> {
  const userId = currentUserId()
  if (userId === null || !offlineEnabled()) return
  const categories = await readCatalog<UserCategory[]>(userId, 'categories')
  if (categories) await writeCatalog(userId, 'categories', change(categories))
}

async function queueCategoryRecipe(
  userId: number,
  id: UserCategoryId,
  recipeId: RecipeId,
  add: boolean,
): Promise<UserCategory> {
  const current = (await readCatalog<UserCategory[]>(userId, 'categories'))?.find((c) => c.id === id)
  if (!current) throw new Error('Offline nicht verfügbar')
  const op = { kind: 'categoryRecipe', categoryId: id, recipeId, add, categoryName: current.name } as const
  await enqueue(userId, op)
  const changed = { ...op, recipeId: resolveRecipeId(recipeId) }
  await changeStoredCategories((list) => applyCategoryOp(list, changed))
  return withQueuedCategoryOps([current])[0]
}

// Changes still waiting for the upload stay visible, also over a newer answer of the server.
async function withQueuedCategories(list: UserCategory[]): Promise<UserCategory[]> {
  const userId = currentUserId()
  if (userId === null || !offlineEnabled()) return list
  await ensureQueueLoaded(userId)
  return withQueuedCategoryOps(list)
}

// An editor save registered under the temp id must still hold back a read of the real id, and the other way round.
function pendingSaveForEither(id: RecipeId): Promise<void> | null {
  const other = isTempId(id) ? resolveRecipeId(id) : tempIdFor(id)
  const waits = [pendingSaveFor(id), other === null || other === id ? null : pendingSaveFor(other)].filter(
    (w): w is Promise<void> => w !== null,
  )
  return waits.length === 0 ? null : waits.length === 1 ? waits[0] : Promise.all(waits).then(ignore)
}

// A temp id, or a recipe whose changes are still waiting, is read from the device even online: the server copy is
// older (or doesn't exist yet) and would replace the local edits.
// `opened: false` for reads that aren't a visit (the refetch after a rating): they refresh an existing copy but don't
// move it up the LRU order or add one.
// `fromServer`: no answer from the cache when the network fails.
async function readRecipe(
  id: RecipeId,
  { opened = true, fromServer = false }: { opened?: boolean; fromServer?: boolean } = {},
): Promise<Recipe> {
  const userId = currentUserId()
  if (userId !== null && offlineEnabled()) {
    const loading = ensureQueueLoaded(userId)
    if (loading) await loading
    const resolved = resolveRecipeId(id)
    if (isTempId(resolved) || hasPendingOps([resolved])) {
      const cached = await readCachedRecipe(userId, resolved)
      if (!cached) throw new Error('Offline nicht verfügbar')
      return cached
    }
    id = resolved
  }
  if (fromServer) return live.getRecipe(id)
  return offlineRead(
    () => live.getRecipe(id),
    (userId) => readCachedRecipe(userId, id),
    opened ? cacheOpenedRecipe : (userId, recipe) => cacheRecipe(userId, recipe, { onlyIfCached: true }),
  )
}

// A finished sync pass (not a skipped one), whoever started it: the catalog reloads its categories then (#636).
const syncedListeners = new Set<() => void>()
const notifiedPasses = new WeakSet<Promise<unknown>>()

const offline = {
  isOffline,
  subscribe: subscribeOffline,
  onConnectionTypeChange,
  enabled: offlineEnabled,
  imageUrl: offlineImageUrl,
  // Never rejects: without a usable store (no IndexedDB, private mode) nothing is pinned.
  isPinned: (id: RecipeId): Promise<boolean> => {
    const userId = currentUserId()
    return userId === null ? Promise.resolve(false) : isRecipePinned(userId, id).catch(() => false)
  },
  // Upserts: the recipe may have been opened before offline mode was switched on.
  setPinned: async (recipe: Recipe, pinned: boolean): Promise<void> => {
    const userId = currentUserId()
    if (userId === null) return
    await pinCachedRecipe(userId, recipe, pinned)
    await enforceOfflineLimits(limitBytes())
    if (pinned) inBackground(storeImagesOf(userId, recipe))
  },
  syncedAt: (): Promise<number | undefined> => {
    const userId = currentUserId()
    return userId === null ? Promise.resolve(undefined) : readSyncedAt(userId).catch(() => undefined)
  },
  queueState,
  recordConflict,
  rememberStamp,
  subscribeQueue,
  onQueueEvent,
  // Changes the server rejected during the upload (O4), until the user dismisses them.
  conflicts: queueConflicts,
  subscribeConflicts,
  dismissConflict: async (id: string): Promise<void> => {
    const userId = currentUserId()
    if (userId !== null) await dismissConflict(userId, id)
  },
  resolveId: resolveRecipeId,
  upload,
  // Ticks on shopping lists (#827): whether they work offline, which ones wait, by item.
  listsOffline,
  queuedTicks,
  subscribeTicks,
  uploadTicks,
  // Resolves once the waiting changes and the temp-id aliases of the signed-in user are known.
  loadQueue: async (): Promise<void> => {
    const userId = currentUserId()
    if (userId !== null) await ensureQueueLoaded(userId)
  },
  // „Cache leeren“: recipes, images and waiting changes of this device.
  clear: () => clearOfflineCache(resetOfflineState),
  // „Belegter Speicher“ split into „Rezepte“, „Bilder“ (#640) and „Einkaufslisten“ (#827).
  storage: storageBreakdown,
  // „Nur Bilder löschen“ (#640): „Bilder speichern“ goes to „Aus“ first, so no sync stores new ones, then the images
  // go and every recipe's bytes are measured again for the limit. Recipes and waiting changes stay.
  // A failed clear puts the previous mode back: the images are still there, and the error says nothing happened.
  clearImages: async (): Promise<void> => {
    const before = loadOfflineSettings()
    saveOfflineSettings({ ...before, images: 'off' })
    try {
      await clearCachedImages()
    } catch (error) {
      saveOfflineSettings({ ...loadOfflineSettings(), images: before.images })
      throw error
    }
    forgetOfflineImageUrls()
    await enforceOfflineLimits(limitBytes())
  },
  // „Nur Einkaufslisten löschen“ (#827). The setting stays: a list is stored again when it is opened.
  clearLists: async (): Promise<void> => {
    const userId = currentUserId()
    if (userId !== null) await clearKeptLists(userId)
  },
  onSynced: (handler: () => void): (() => void) => {
    syncedListeners.add(handler)
    return () => {
      syncedListeners.delete(handler)
    }
  },
  sync: () => {
    const userId = currentUserId()
    if (userId === null) return Promise.resolve('skipped' as const)
    // Before the checks for recipes: ticks don't wait for Wi-Fi.
    inBackground(uploadTicks().catch(ignore))
    const pass = syncOffline(userId, {
      upload,
      getRecipe: live.getRecipe,
      getSyncState: live.getSyncState,
      searchRecipes: live.searchRecipes,
      appVersion: __FOODLY_VERSION__,
      isCurrent: () => currentUserId() === userId,
      isRemoved: USE_MOCKS ? (e) => isRemovedError(e) || isMockNotFound(e) : isRemovedError,
      catalogs: {
        me: (etag) => loadCatalog('me', etag),
        tags: (etag) => loadCatalog('tags', etag),
        ingredients: (etag) => loadCatalog('ingredients', etag),
        categories: (etag) => loadCatalog('categories', etag),
      },
    })
    // Two callers joining one running pass get the same promise; the guard keeps that to one notice per pass.
    if (!notifiedPasses.has(pass)) {
      notifiedPasses.add(pass)
      void pass.then((result) => {
        if (result !== 'done') return
        for (const fn of syncedListeners) {
          try {
            fn()
          } catch {
            // One failing listener must not keep the others from hearing about the pass.
          }
        }
      }, ignore)
    }
    return pass
  },
}

const mealPlan = {
  list: (range: MealPlanRange): Promise<MealPlanEntry[]> =>
    USE_MOCKS ? socket.request<MealPlanEntry[]>('mealPlan.list', range) : mealPlanRest.list(range),
  create: async (input: MealPlanEntryInput): Promise<MealPlanEntry> => {
    requireOnline()
    return USE_MOCKS ? socket.request<MealPlanEntry>('mealPlan.create', { input }) : mealPlanRest.create(input)
  },
  update: async (id: MealPlanEntryId, patch: MealPlanEntryPatch): Promise<MealPlanEntry> => {
    requireOnline()
    return USE_MOCKS ? socket.request<MealPlanEntry>('mealPlan.update', { id, patch }) : mealPlanRest.update(id, patch)
  },
  remove: async (id: MealPlanEntryId): Promise<void> => {
    requireOnline()
    return USE_MOCKS ? socket.request<void>('mealPlan.remove', { id }) : mealPlanRest.remove(id)
  },
  copy: async (input: MealPlanCopyInput): Promise<MealPlanCopyResult> => {
    requireOnline()
    return USE_MOCKS ? socket.request<MealPlanCopyResult>('mealPlan.copy', { input }) : mealPlanRest.copy(input)
  },
  // The rows of a day, own ones per plan (#841): all plans' at once, by plan and position.
  slots: {
    list: (): Promise<MealSlot[]> =>
      USE_MOCKS ? socket.request<MealSlot[]>('mealPlan.slots.list') : mealPlanRest.slots.list(),
    create: async (input: MealSlotInput): Promise<MealSlot> => {
      requireOnline()
      return USE_MOCKS ? socket.request<MealSlot>('mealPlan.slots.create', { input }) : mealPlanRest.slots.create(input)
    },
    update: async (id: MealSlotId, patch: MealSlotPatch): Promise<MealSlot> => {
      requireOnline()
      return USE_MOCKS
        ? socket.request<MealSlot>('mealPlan.slots.update', { id, patch })
        : mealPlanRest.slots.update(id, patch)
    },
    /** `ids`: all slots of the plan in their new order, else 409 SLOTS_CHANGED. */
    reorder: async (groupId: GroupId | null, ids: MealSlotId[]): Promise<MealSlot[]> => {
      requireOnline()
      return USE_MOCKS
        ? socket.request<MealSlot[]>('mealPlan.slots.reorder', { groupId, ids })
        : mealPlanRest.slots.reorder(groupId, ids)
    },
    remove: async (id: MealSlotId, removal?: MealSlotRemoval): Promise<void> => {
      requireOnline()
      return USE_MOCKS
        ? socket.request<void>('mealPlan.slots.remove', { id, removal })
        : mealPlanRest.slots.remove(id, removal)
    },
  },
}

const liveShopping = {
  get: (
    id: ShoppingListId,
    version?: number,
    signal?: AbortSignal,
  ): Promise<ShoppingList | typeof SHOPPING_UNCHANGED> =>
    USE_MOCKS
      ? socket.request<ShoppingList | typeof SHOPPING_UNCHANGED>('shopping.get', { id, version })
      : shoppingRest.get(id, version, signal),
  updateItem: (
    id: ShoppingListId,
    itemId: ShoppingItemId,
    patch: ShoppingItemPatch,
    signal?: AbortSignal,
  ): Promise<ShoppingList> =>
    USE_MOCKS
      ? socket.request<ShoppingList>('shopping.updateItem', { id, itemId, patch })
      : shoppingRest.updateItem(id, itemId, patch, signal),
}

const isListGone = (e: unknown) => e instanceof ApiError && e.status === 404

// The device's copy follows every answer about a list (#827). An opened list is stored on the connections the setting
// allows, any other answer only refreshes a copy that exists.
async function kept(answer: Promise<ShoppingList>, { opened = false } = {}): Promise<ShoppingList> {
  const list = await answer
  const userId = currentUserId()
  if (userId === null || !listsOffline()) return list
  if (opened && !(await canKeepLists().catch(() => false))) return list
  await keepList(userId, list, { onlyIfKept: !opened }).catch(ignore)
  return list
}

async function openShoppingList(id: ShoppingListId): Promise<ShoppingList> {
  // Without a version the server always answers the list.
  const live = () => kept(liveShopping.get(id) as Promise<ShoppingList>, { opened: true })
  const userId = currentUserId()
  if (userId === null || !listsOffline()) return live()
  // Ticks still waiting are laid over the list by the page, so they must be known first.
  await ensureQueueLoaded(userId)?.catch(ignore)
  return withOfflineFallback(
    () =>
      live().catch(async (e: unknown) => {
        if (isListGone(e)) await dropKeptList(userId, id).catch(ignore)
        throw e
      }),
    () => readKeptList(userId, id),
  )
}

// An unchanged list answers SHOPPING_UNCHANGED (304). Never from the device: the polling keeps what it shows. It is
// also what notices a connection that comes back without an `online` event, which then uploads the waiting ticks.
async function pollShoppingList(
  id: ShoppingListId,
  version: number,
  signal?: AbortSignal,
): Promise<ShoppingList | typeof SHOPPING_UNCHANGED> {
  try {
    const answer = await liveShopping.get(id, version, signal)
    if (listsOffline()) markReachable(true)
    return answer === SHOPPING_UNCHANGED ? answer : await kept(Promise.resolve(answer), { opened: true })
  } catch (e) {
    // An aborted request says nothing about the connection.
    if (e instanceof NetworkError && !signal?.aborted && listsOffline()) markReachable(false)
    const userId = currentUserId()
    if (isListGone(e) && userId !== null) await dropKeptList(userId, id).catch(ignore)
    throw e
  }
}

function getShoppingList(id: ShoppingListId): Promise<ShoppingList>
function getShoppingList(
  id: ShoppingListId,
  version: number,
  signal?: AbortSignal,
): Promise<ShoppingList | typeof SHOPPING_UNCHANGED>
function getShoppingList(
  id: ShoppingListId,
  version?: number,
  signal?: AbortSignal,
): Promise<ShoppingList | typeof SHOPPING_UNCHANGED> {
  return version === undefined ? openShoppingList(id) : pollShoppingList(id, version, signal)
}

// Answers to uploaded ticks, for the page that shows the list.
const listListeners = new Set<(list: ShoppingList) => void>()
const announceList = (list: ShoppingList) => listListeners.forEach((fn) => fn(list))

const TICK_TIMEOUT_MS = 20_000

// Without the limit a request on a dead connection would hold up every later tick.
async function uploadTick(listId: ShoppingListId, itemId: ShoppingItemId, checked: boolean): Promise<void> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TICK_TIMEOUT_MS)
  try {
    // Shown and stored before the tick leaves the queue, so it never flickers back.
    announceList(await kept(liveShopping.updateItem(listId, itemId, { checked }, controller.signal)))
  } catch (e) {
    // The item (or the list) is gone, or the tick was refused: the copy is behind.
    if (e instanceof ApiError && e.status < 500) inBackground(refreshList(listId).catch(ignore))
    throw e
  } finally {
    clearTimeout(timer)
  }
}

async function refreshList(id: ShoppingListId): Promise<void> {
  try {
    announceList(await kept(liveShopping.get(id) as Promise<ShoppingList>))
  } catch (e) {
    const userId = currentUserId()
    if (isListGone(e) && userId !== null) await dropKeptList(userId, id)
  }
}

// On any connection, whatever „Hochladen“ says (#827). Resolves whether no tick waits any more.
async function uploadTicks(): Promise<boolean> {
  const userId = currentUserId()
  if (userId === null || !offlineEnabled()) return true
  try {
    await ensureQueueLoaded(userId)
  } catch {
    // No usable store (private mode): no tick waits, `setChecked` sent each one directly.
    return true
  }
  if (queuedTicks().size > 0 && navigator.onLine !== false) await flushQueue(userId, uploadDeps, 'ticks')
  return queuedTicks().size === 0
}

const invitesPath = ({ kind, id }: ShareTarget) => `/${kind === 'recipe' ? 'recipes' : 'categories'}/${id}/invites`

// Invite links (#873, #874). Not the registration codes, which are admin.invites.
const invites = {
  // Owner and editors of a recipe manage them, of a category only its owner (403 otherwise); at most 20 active ones each
  // (409), like the public links.
  list: async (target: ShareTarget): Promise<ShareInvite[]> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<ShareInvite[]>('invites.list', { target })
      : rest.get<{ data: ShareInvite[] }>(invitesPath(target)).then((r) => r.data)
  },
  create: async (target: ShareTarget, input: ShareInviteInput): Promise<ShareInvite> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<ShareInvite>('invites.create', { target, input })
      : rest.post<ShareInvite>(invitesPath(target), input)
  },
  revoke: async (target: ShareTarget, inviteId: number): Promise<void> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<void>('invites.revoke', { target, inviteId })
      : rest.del(`${invitesPath(target)}/${inviteId}`)
  },
  // Works signed out, like publicRecipe.
  preview: async (token: string): Promise<InvitePreview> => {
    const invite = await (USE_MOCKS
      ? socket.request<InvitePreview>('invites.preview', { token })
      : rest.getPublic<InvitePreview>(`/public/invites/${encodeURIComponent(token)}`))
    // Nothing else on that page notices that the network is back, and „Annehmen“ stays locked until then.
    markReachable(true)
    return invite
  },
  accept: async (token: string): Promise<AcceptedInvite> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<AcceptedInvite>('invites.accept', { token })
      : rest.post<AcceptedInvite>(`/invites/${encodeURIComponent(token)}/accept`)
  },
}

const shopping = {
  lists: (): Promise<ShoppingListSummary[]> => {
    const live = () => (USE_MOCKS ? socket.request<ShoppingListSummary[]>('shopping.lists') : shoppingRest.lists())
    const userId = currentUserId()
    if (userId === null || !listsOffline()) return live()
    return withOfflineFallback(
      async () => {
        const lists = await live()
        if (await canKeepLists().catch(() => false)) await keepListOverview(userId, lists).catch(ignore)
        return lists
      },
      () => readListOverview(userId),
    )
  },
  create: async (input: ShoppingListInput): Promise<ShoppingList> => {
    requireOnline()
    return USE_MOCKS ? socket.request<ShoppingList>('shopping.create', { input }) : shoppingRest.create(input)
  },
  rename: async (id: ShoppingListId, name: string): Promise<ShoppingList> => {
    requireOnline()
    return kept(
      USE_MOCKS ? socket.request<ShoppingList>('shopping.rename', { id, name }) : shoppingRest.rename(id, name),
    )
  },
  setCategoryOrder: async (id: ShoppingListId, order: IngredientCategory[] | null): Promise<ShoppingList> => {
    requireOnline()
    return kept(
      USE_MOCKS
        ? socket.request<ShoppingList>('shopping.setCategoryOrder', { id, order })
        : shoppingRest.setCategoryOrder(id, order),
    )
  },
  remove: async (id: ShoppingListId): Promise<void> => {
    requireOnline()
    await (USE_MOCKS ? socket.request<void>('shopping.remove', { id }) : shoppingRest.remove(id))
    const userId = currentUserId()
    if (userId !== null) await dropKeptList(userId, id).catch(ignore)
  },
  // Opening a list (from the device without network, #827) or, with the known version, polling it.
  get: getShoppingList,
  // Always the server's state: „Übernehmen“ (#826) compares versions, which a copy would falsify.
  getLive: (id: ShoppingListId): Promise<ShoppingList> => liveShopping.get(id) as Promise<ShoppingList>,
  addItems: async (id: ShoppingListId, items: ShoppingItemInput[]): Promise<ShoppingList> => {
    requireOnline()
    return kept(
      USE_MOCKS ? socket.request<ShoppingList>('shopping.addItems', { id, items }) : shoppingRest.addItems(id, items),
    )
  },
  updateItem: async (id: ShoppingListId, itemId: ShoppingItemId, patch: ShoppingItemPatch): Promise<ShoppingList> => {
    requireOnline()
    return kept(liveShopping.updateItem(id, itemId, patch))
  },
  // With lists kept offline every tick goes through the stored queue, online too: a tick on its way when the phone
  // loses the network or the app is killed is then not lost. Undefined: queued, the answer comes by `onListAnswer`.
  setChecked: async (
    id: ShoppingListId,
    { id: itemId, name }: Pick<ShoppingItem, 'id' | 'name'>,
    checked: boolean,
  ): Promise<ShoppingList | undefined> => {
    const userId = currentUserId()
    const direct = () => shopping.updateItem(id, itemId, { checked })
    if (userId === null || !listsOffline()) return direct()
    try {
      await enqueue(userId, { kind: 'shoppingCheck', listId: id, itemId, checked, name })
    } catch {
      // No usable store (private mode).
      return direct()
    }
    inBackground(uploadTicks().catch(ignore))
    return undefined
  },
  onListAnswer: (handler: (list: ShoppingList) => void): (() => void) => {
    listListeners.add(handler)
    return () => {
      listListeners.delete(handler)
    }
  },
  removeItem: async (id: ShoppingListId, itemId: ShoppingItemId): Promise<void> => {
    requireOnline()
    return USE_MOCKS ? socket.request<void>('shopping.removeItem', { id, itemId }) : shoppingRest.removeItem(id, itemId)
  },
  clearChecked: async (id: ShoppingListId): Promise<ShoppingList> => {
    requireOnline()
    return kept(
      USE_MOCKS ? socket.request<ShoppingList>('shopping.clearChecked', { id }) : shoppingRest.clearChecked(id),
    )
  },
  // Its share leaves every item, open or ticked; 404 if the recipe isn't on the list.
  removeRecipe: async (id: ShoppingListId, recipeId: RecipeId): Promise<ShoppingList> => {
    requireOnline()
    return kept(
      USE_MOCKS
        ? socket.request<ShoppingList>('shopping.removeRecipe', { id, recipeId })
        : shoppingRest.removeRecipe(id, recipeId),
    )
  },
}

// Reads and writes go over REST; with VITE_MOCK=1 (opt-in; Skaile preview default)
// everything goes through the socket's mock responder instead.
export const foodly = {
  auth,
  offline,
  // An offline `me` still sets the stub user, so the note and comment stubs know whose data they hold.
  me: (): Promise<User> =>
    USE_MOCKS
      ? taggedCatalogRead('me')
      : taggedCatalogRead('me').then(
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
  // The user's own and those shared with them (#878), in the order they gave them.
  listCategories: (): Promise<UserCategory[]> => taggedCatalogRead('categories').then(withQueuedCategories),

  createCategory: async (input: CategoryInput): Promise<UserCategory> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<UserCategory>('categories.create', { input })
      : rest.post<UserCategory>('/categories', input)
  },

  updateCategory: async (id: UserCategoryId, input: CategoryInput): Promise<UserCategory> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<UserCategory>('categories.update', { id, input })
      : rest.put<UserCategory>(`/categories/${id}`, input)
  },

  deleteCategory: async (id: UserCategoryId): Promise<void> => {
    requireOnline()
    return USE_MOCKS ? socket.request<void>('categories.delete', { id }) : rest.del(`/categories/${id}`)
  },

  // One recipe at a time, so nobody overwrites what others changed meanwhile (#885). For the owner and editors; an editor
  // adds only what they can pass on themselves (422 RECIPE_NOT_SHAREABLE). Queued offline.
  addToCategory: (id: UserCategoryId, recipeId: RecipeId): Promise<UserCategory> =>
    writeOrQueue(
      { recipeIds: [resolveRecipeId(recipeId)], categoryId: id },
      async () => {
        const saved = await liveWrite.addToCategory(id, resolveRecipeId(recipeId))
        await changeStoredCategories((list) => list.map((c) => (c.id === id ? saved : c))).catch(ignore)
        return (await withQueuedCategories([saved]))[0]
      },
      (userId) => queueCategoryRecipe(userId, id, recipeId, true),
    ),
  // The owner removes every recipe, an editor those they added (403 otherwise).
  removeFromCategory: (id: UserCategoryId, recipeId: RecipeId): Promise<void> =>
    writeOrQueue(
      { recipeIds: [resolveRecipeId(recipeId)], categoryId: id },
      async () => {
        const op = { kind: 'categoryRecipe', categoryId: id, recipeId: resolveRecipeId(recipeId), add: false } as const
        await liveWrite.removeFromCategory(id, op.recipeId)
        await changeStoredCategories((list) => applyCategoryOp(list, { ...op, categoryName: '' })).catch(ignore)
      },
      async (userId) => {
        await queueCategoryRecipe(userId, id, recipeId, false)
      },
    ),

  // The backend answers the new orders ({ data: [{ id, order }] }); the caller already knows them.
  reorderCategories: async (ids: UserCategoryId[]): Promise<void> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<void>('categories.reorder', { categoryIds: ids })
      : rest.put('/categories/order', { categoryIds: ids } satisfies CategoryOrderInput).then(() => undefined)
  },

  // Sharing a category (#877). Everyone in it reads who is, only the owner changes it (403 otherwise), one person or group
  // at a time. A recipe in it is visible to all of them, at most in the role its adder has on it.
  getCategoryMembers: async (id: UserCategoryId): Promise<CategoryMembers> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<CategoryMembers>('categories.members', { id })
      : rest.get<CategoryMembers>(`/categories/${id}/members`)
  },
  setCategoryMember: async (id: UserCategoryId, userId: UserId, role: CategoryRole): Promise<CategoryMembers> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<CategoryMembers>('categories.setMember', { id, userId, role })
      : rest.put<CategoryMembers>(`/categories/${id}/members/${userId}`, { role })
  },
  setCategoryGroup: async (id: UserCategoryId, groupId: GroupId, role: CategoryRole): Promise<CategoryMembers> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<CategoryMembers>('categories.setGroup', { id, groupId, role })
      : rest.put<CategoryMembers>(`/categories/${id}/groups/${groupId}`, { role })
  },
  removeCategoryMember: async (id: UserCategoryId, userId: UserId): Promise<void> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<void>('categories.removeMember', { id, userId })
      : rest.del(`/categories/${id}/members/${userId}`)
  },
  removeCategoryGroup: async (id: UserCategoryId, groupId: GroupId): Promise<void> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<void>('categories.removeGroup', { id, groupId })
      : rest.del(`/categories/${id}/groups/${groupId}`)
  },
  // 404 (already out) counts as success; 409 ACCESS_VIA_GROUP: the access comes from a group, which they leave instead.
  leaveCategory: async (id: UserCategoryId): Promise<void> => {
    requireOnline()
    await (
      USE_MOCKS ? socket.request<void>('categories.leave', { id }) : rest.del(`/categories/${id}/members/me`)
    ).catch(alreadyLeft)
  },
  // To a direct editor only (422 otherwise). The answer is the category as the caller, now an editor, sees it.
  transferCategory: async (id: UserCategoryId, userId: UserId): Promise<UserCategory> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<UserCategory>('categories.transferOwner', { id, userId })
      : rest.put<UserCategory>(`/categories/${id}/owner`, { userId })
  },
  // The shared categories that pass a recipe on, for its owner and editors (403 otherwise).
  recipeAccess: async (id: RecipeId): Promise<RecipeCategoryAccess[]> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<RecipeCategoryAccess[]>('recipes.access', { id })
      : rest.get<{ categories: RecipeCategoryAccess[] }>(`/recipes/${id}/access`).then((r) => r.categories)
  },

  // Reads wait for an editor save still in flight (see pendingSaves.ts).
  searchRecipes: (query: RecipeSearchQuery, page: number): Promise<PaginatedRecipes> =>
    afterSave(allPendingSaves(), () =>
      offlineRead(
        () => live.searchRecipes(query, page),
        (userId) => cachedSearch(userId, query, page),
        // Search results are previews, not full recipes: nothing to cache.
        () => Promise.resolve(),
      ),
    ),

  getRecipe: (id: RecipeId, options?: { opened?: boolean }): Promise<Recipe> =>
    afterSave(pendingSaveForEither(id), () => readRecipe(id, options)),
  // The server's recipe versions for the offline sync (#625).
  getSyncState: (): Promise<RecipeSyncState[]> => live.getSyncState(),
  // For the export (#646): straight from the server, so a dropped connection fails instead of quietly answering with an
  // old or partial cache. Not a visit either: a long export must not push the opened recipes out of the cache.
  getRecipeForExport: (id: RecipeId): Promise<Recipe> =>
    afterSave(pendingSaveForEither(id), () => readRecipe(id, { fromServer: true })),
  // Every recipe the user can see (previews), by name. Changes still waiting for upload count: a recipe created offline
  // joins at the end, one deleted offline is left out.
  listRecipesForExport: (): Promise<Recipe[]> =>
    afterSave(allPendingSaves(), async () => {
      const all: Recipe[] = []
      for (let page: number | null = 1; page !== null; ) {
        const result: PaginatedRecipes = await live.searchRecipes({ sort: { field: 'name', order: 'asc' } }, page)
        all.push(...result.items)
        page = result.cursor
      }
      markReachable(true)
      const userId = currentUserId()
      const visible = all.filter((r) => canViewRecipe(r, userId))
      if (userId === null || !offlineEnabled()) return visible
      await ensureQueueLoaded(userId)
      const pending = pendingRecipeIds()
      if (pending.size === 0) return visible
      const local = (await listCachedRecipes(userId)).filter((r) => pending.has(r.id))
      const localIds = new Set(local.map((r) => r.id))
      return [
        ...visible.filter((r) => !pending.has(r.id) || localIds.has(r.id)),
        ...local.filter((r) => isTempId(r.id)),
      ]
    }),
  // The image file itself, typed by its content. null: the server no longer has it (404) or it is no image.
  getRecipeImage: async (image: ImageRef, signal?: AbortSignal): Promise<Blob | null> => {
    const failed = (e: unknown): never => {
      throw signal?.aborted ? e : new NetworkError(e)
    }
    const res = await fetch(recipeImageSrc(image), { signal }).catch(failed)
    if (res.status === 404) return null
    if (!res.ok) throw await apiError(res)
    const data = await res.arrayBuffer().catch(failed)
    // The mock's images are SVG files from public/; the backend only stores raster images.
    const type = imageType(res.headers.get('content-type') ?? '', new Uint8Array(data), { svg: USE_MOCKS })
    return type ? new Blob([data], { type }) : null
  },

  // Resolves to the recipe with the new rating. Offline (or behind queued changes) the rating waits in the queue.
  setMyRating: (id: RecipeId, rating: number): Promise<Recipe> =>
    Promise.resolve().then(() => {
      assertRating(rating)
      return writeRating(id, rating)
    }),
  clearMyRating: (id: RecipeId): Promise<Recipe> => writeRating(id, null),
  // The own rating a just imported recipe had in its file (#831). Unlike setMyRating it loads no recipe afterwards,
  // so a failed reload can't read as a failed rating.
  rateImported: async (id: RecipeId, rating: number): Promise<void> => {
    assertRating(rating)
    const resolved = resolveRecipeId(id)
    await writeOrQueue<unknown>(
      { recipeIds: [resolved] },
      () => liveWrite.setRating(resolved, rating),
      (userId) => queueRating(userId, resolved, rating),
    )
  },

  // The Android app's release beside the web build (#561): version and APK size from /app/version.json.
  appRelease: (): Promise<AppRelease> => (USE_MOCKS ? socket.request<AppRelease>('app.release') : fetchAppRelease()),

  // „Nach Updates suchen“ in the Android app (#562): version.json from VITE_APP_URL against the installed versionCode,
  // and in a release build against the running and the queued web bundle (#794).
  // Only where canCheckAppUpdate() (src/hooks/useAppUpdate.ts); elsewhere it throws.
  appUpdate: async (): Promise<AppUpdate> => {
    const urls = releaseUrls(appUrl())
    const [build, versionName, live] = await Promise.all([nativeAppBuild(), nativeAppVersion(), liveUpdateState()])
    if (!urls || build === null) throw new Error('Keine Update-Prüfung in dieser Umgebung')
    const runningVersion = releaseVersion(__FOODLY_RELEASE__)
    return checkAppUpdate(
      { build, versionName, runningVersion },
      urls,
      () => (USE_MOCKS ? socket.request<unknown>('app.latest') : fetchLatestApp(urls.versionUrl)),
      live,
    )
  },

  // The server's release version for the profile (#736): `version` of GET /health, null before Backend #735.
  serverVersion: (): Promise<string | null> =>
    (USE_MOCKS ? socket.request<unknown>('health') : rest.get<unknown>('/health')).then(parseServerVersion),

  // Own recipes (F4, B19) from the search's `total`; the mock counts its data the same way.
  countMyRecipes: (): Promise<number> =>
    USE_MOCKS
      ? socket.request<number>('recipes.countMine')
      : rest
          .post<PaginatedResponse<RecipePreview>>('/recipes/search?page=1&limit=1', {
            filters: { accessRights: ['owner'] },
          } satisfies RecipeSearchQuery)
          .then((res) => {
            if (typeof res.total !== 'number') throw new Error('Keine Rezeptzahl vom Server')
            return res.total
          }),

  // URL import (#358): the page as text, fetched on the device; REST mode falls back to the backend (#478, #508). Lazy,
  // not in the entry chunk.
  fetchRecipePage: (url: string, signal?: AbortSignal): Promise<string> =>
    import('./importPage').then((m) =>
      USE_MOCKS ? m.fetchRecipePage(url, signal) : m.fetchRecipePageDeviceFirst(url, signal),
    ),
  // Mock mode never asks a server: the import dialog's demo hint says so.
  importFetchesOnDeviceOnly: (): boolean => USE_MOCKS,

  // The recipe image of a URL import (#394): the backend downloads and stores it (POST /import/image, #478). Mock mode
  // fetches nothing and stores a mock upload. A result the caller no longer wants (signal aborted) is not handed over.
  importImage: async (url: string, signal: AbortSignal): Promise<UploadedImage> => {
    requireOnline()
    const image = USE_MOCKS
      ? await foodly.uploadImage(new Blob([], { type: 'image/jpeg' }))
      : await rest.post<UploadedImage>('/import/image', { url })
    signal.throwIfAborted()
    return image
  },

  // Note and comments of a recipe created offline wait on the device until its upload (comments.ts, myNotes.ts). The
  // module loads before withStubId resolves the id, so a local write can't land under the temp id after the upload
  // has already taken its data.
  getMyNote: (id: RecipeId): Promise<string> =>
    import('./myNotes').then((m) =>
      withStubId(id, (rid) => (isTempId(rid) ? m.readTempNote(rid) : live.getMyNote(rid))),
    ),
  setMyNote: (id: RecipeId, text: string): Promise<void> =>
    import('./myNotes').then((m) =>
      withStubId(id, (rid) => (isTempId(rid) ? m.writeTempNote(rid, text) : live.setMyNote(rid, text))),
    ),
  // Units of the user's own recipes, for the glossary; offline the last list loaded.
  listMyUnits: (): Promise<string[]> => catalogRead('myUnits', live.listMyUnits),
  listComments: (id: RecipeId): Promise<RecipeComment[]> =>
    import('./comments').then((m) =>
      withStubId(id, (rid) => (isTempId(rid) ? m.readTempComments(rid) : live.listComments(rid))),
    ),
  addComment: (id: RecipeId, text: string): Promise<RecipeComment> =>
    import('./comments').then((m) =>
      withStubId(id, (rid) => (isTempId(rid) ? m.addTempComment(rid, text) : live.addComment(rid, text))),
    ),
  // The server lets the author and the recipe owner delete (403 otherwise).
  deleteComment: (id: RecipeId, commentId: string): Promise<void> =>
    import('./comments').then((m) =>
      withStubId(id, (rid) =>
        isTempId(rid) ? m.deleteTempComment(rid, commentId) : live.deleteComment(rid, commentId),
      ),
    ),
  // The editor's „Kopie erstellen“ draft (#542): created from `input` with the caller as owner; images of the source
  // may be reused without uploading them again (#541). Categories are the caller's to set.
  copyRecipe: async (id: RecipeId, input: CreateRecipe): Promise<Recipe> => {
    requireOnline()
    const source = resolveRecipeId(id)
    return USE_MOCKS
      ? socket.request<Recipe>('recipes.copy', { id: source, input })
      : rest.post<Recipe>(`/recipes/${source}/copy`, input)
  },

  deleteRecipe: (id: RecipeId): Promise<void> => {
    const resolved = resolveRecipeId(id)
    const dropCopy = () => {
      const userId = currentUserId()
      if (userId !== null) inBackground(removeCachedRecipe(userId, resolved).catch(ignore))
    }
    return writeOrQueue(
      { recipeIds: [resolved], deletes: true },
      () => liveWrite.deleteRecipe(resolved).then(dropCopy),
      async (userId) => {
        const name = (await readCachedRecipe(userId, resolved))?.name
        await enqueue(userId, { kind: 'delete', id: resolved, name })
        await removeCachedRecipe(userId, resolved)
      },
    )
  },

  // An editor or viewer leaves the share (#544). Not queued: leaving needs the server. A 404 means the user is already out
  // (another tab, a double click), which is the goal, so it counts as success.
  // `keepCopy`: the user still sees the recipe through a group, so the offline copy and its pin stay.
  leaveRecipe: async (id: RecipeId, { keepCopy = false }: { keepCopy?: boolean } = {}): Promise<void> => {
    requireOnline()
    await (USE_MOCKS ? socket.request<void>('recipes.leave', { id }) : rest.del(`/recipes/${id}/members/me`)).catch(
      alreadyLeft,
    )
    if (keepCopy) return
    // Awaited: the list the user lands on must not still find the recipe in the offline store. The pin goes with it.
    const userId = currentUserId()
    if (userId !== null) await removeCachedRecipe(userId, id).catch(ignore)
  },

  // Most used first (own use, then all, #568): the order the tag picker suggests in.
  listTags: (): Promise<Tag[]> => taggedCatalogRead('tags').then(withQueuedTags),

  // A search over all tags of all users (#694/#700), for the tag picker's suggestions. Without network it asks
  // nothing and finds nothing: the picker has its local list. The answer is filtered and capped here too, so a backend
  // that doesn't know `q` yet (it answers with the plain list) can't flood the picker.
  searchTags: async (q: string, limit = 10): Promise<Tag[]> => {
    const key = tagKey(q)
    if (key === '' || isOffline() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return []
    const found = await (USE_MOCKS
      ? socket.request<Tag[]>('tags.search', { q, limit })
      : rest.get<PaginatedResponse<Tag>>(`/tags?q=${encodeURIComponent(q)}&limit=${limit}`).then((r) => r.data))
    return found.filter((t) => tagKey(tagName(t)).includes(key)).slice(0, limit)
  },

  listIngredients: (): Promise<Ingredient[]> => taggedCatalogRead('ingredients'),

  // Offline: a temp id (negative) until the upload; the upload's idChanged event and resolveId carry the real one.
  createRecipe: (input: CreateRecipe): Promise<Recipe> =>
    writeOrQueue(
      { recipeIds: [] },
      () => liveWrite.createRecipe(input),
      async (userId) => {
        const tempId = await nextTempId(userId)
        return queueRecipeWrite(userId, tempId, input, { kind: 'create', tempId, input })
      },
    ),

  // For the file import (#647): never queued, so a failure is one and nothing is reported as created that isn't.
  createRecipeOnline: async (input: CreateRecipe): Promise<Recipe> => {
    requireOnline()
    return liveWrite.createRecipe(input)
  },

  // `signal` drops a save its caller no longer wants (the editor after a conflict, #427) as long as it hasn't left
  // yet: before the PUT, or before it changes the queue. A PUT already sent runs on.
  // `baseUpdatedAt`: the recipe's updatedAt the edit builds on (#558); a recipe changed elsewhere meanwhile is refused
  // as a conflict entry instead of overwritten. Without it, last write wins.
  updateRecipe: (
    id: RecipeId,
    input: CreateRecipe,
    { signal, baseUpdatedAt }: { signal?: AbortSignal; baseUpdatedAt?: string } = {},
  ): Promise<Recipe> => {
    const resolved = resolveRecipeId(id)
    return writeOrQueue(
      { recipeIds: [resolved], signal },
      async () => {
        const base = latestBase(resolved, baseUpdatedAt)
        const userId = currentUserId()
        try {
          const saved = await liveWrite.updateRecipe(resolved, input, base)
          if (base !== undefined) rememberStamp(resolved, base, saved.updatedAt)
          return updateCached(saved)
        } catch (e) {
          if (isStaleError(e) && userId !== null)
            await recordConflict(userId, { kind: 'update', id: resolved, input }, e, 409)
          throw e
        }
      },
      (userId) =>
        queueRecipeWrite(userId, resolved, input, { kind: 'update', id: resolved, input, base: baseUpdatedAt }, signal),
    )
  },

  // Sharing needs the server (#479). Owner and editors change the lists freely, a viewer may only add viewers and viewer
  // groups (Backend #599), anything else is 403. Each call replaces its list(s) and answers all four; a cached copy takes
  // them.
  // The lists as the server holds them now: „Teilen“ applies its changes to these, never to a cached or older copy.
  getRecipeShares: async (id: RecipeId): Promise<RecipeMembers> => {
    requireOnline()
    // Not readRecipe: with changes to the recipe still queued that one answers from the cache.
    return membersOf(await live.getRecipe(id))
  },
  setEditors: (id: RecipeId, userIds: UserId[]): Promise<RecipeMembers> =>
    shareRecipe(
      id,
      () => socket.request<RecipeMembers>('recipes.share', { id, list: 'editors', userIds }),
      () => rest.put<RecipeMembers>(`/recipes/${id}/editors`, { userIds }),
    ),
  setViewers: (id: RecipeId, userIds: UserId[]): Promise<RecipeMembers> =>
    shareRecipe(
      id,
      () => socket.request<RecipeMembers>('recipes.share', { id, list: 'viewers', userIds }),
      () => rest.put<RecipeMembers>(`/recipes/${id}/viewers`, { userIds }),
    ),
  setGroupShares: (id: RecipeId, input: GroupSharesInput): Promise<RecipeMembers> =>
    shareRecipe(
      id,
      () => socket.request<RecipeMembers>('recipes.shareGroups', { id, input }),
      () => rest.put<RecipeMembers>(`/recipes/${id}/groups`, input),
    ),

  // Public links (#516): owner and editors manage them (403 otherwise), at most 20 active ones per recipe (409).
  listPublicLinks: async (id: RecipeId): Promise<PublicLink[]> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<PublicLink[]>('publicLinks.list', { id })
      : rest.get<{ data: PublicLink[] }>(`/recipes/${id}/public-links`).then((r) => r.data)
  },
  createPublicLink: async (id: RecipeId, expiresAt: string | null): Promise<PublicLink> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<PublicLink>('publicLinks.create', { id, expiresAt })
      : rest.post<PublicLink>(`/recipes/${id}/public-links`, { expiresAt })
  },
  deletePublicLink: async (id: RecipeId, linkId: number): Promise<void> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<void>('publicLinks.delete', { id, linkId })
      : rest.del(`/recipes/${id}/public-links/${linkId}`)
  },
  // Works signed out and never touches the offline copies.
  publicRecipe: (token: string): Promise<PublicRecipe> =>
    USE_MOCKS
      ? socket.request<PublicRecipe>('publicLinks.read', { token })
      : rest.getPublic<PublicRecipe>(`/public/recipes/${encodeURIComponent(token)}`),

  // The same for a category (#882), for its owner only.
  listCategoryPublicLinks: async (id: UserCategoryId): Promise<PublicLink[]> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<PublicLink[]>('publicLinks.list', { kind: 'category', id })
      : rest.get<{ data: PublicLink[] }>(`/categories/${id}/public-links`).then((r) => r.data)
  },
  createCategoryPublicLink: async (id: UserCategoryId, expiresAt: string | null): Promise<PublicLink> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<PublicLink>('publicLinks.create', { kind: 'category', id, expiresAt })
      : rest.post<PublicLink>(`/categories/${id}/public-links`, { expiresAt })
  },
  deleteCategoryPublicLink: async (id: UserCategoryId, linkId: number): Promise<void> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<void>('publicLinks.delete', { kind: 'category', id, linkId })
      : rest.del(`/categories/${id}/public-links/${linkId}`)
  },
  // A public category link (#881). Of a recipe a 404 has two reasons: no such link, or the link no longer shows it.
  publicCategory: (token: string): Promise<PublicCategory> =>
    USE_MOCKS
      ? socket.request<PublicCategory>('publicLinks.readCategory', { token })
      : rest.getPublic<PublicCategory>(`/public/categories/${encodeURIComponent(token)}`),
  publicCategoryRecipe: (token: string, id: RecipeId): Promise<PublicRecipe> =>
    USE_MOCKS
      ? socket.request<PublicRecipe>('publicLinks.readCategoryRecipe', { token, id })
      : rest.getPublic<PublicRecipe>(`/public/categories/${encodeURIComponent(token)}/recipes/${id}`),

  // Saves what the link shows as the caller's own recipe (#876). 404/410 like the public reads.
  copyFromPublicLink: async (source: PublicRecipeSource): Promise<Recipe> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<Recipe>('recipes.copyFromPublicLink', source)
      : rest.post<Recipe>('/recipes/from-public-link', source)
  },

  // The owner hands the recipe to one of its editors (#553) and becomes an editor; the answer is the recipe as GET now
  // returns it to them.
  transferOwnership: async (id: RecipeId, userId: UserId): Promise<Recipe> => {
    requireOnline()
    const recipe = USE_MOCKS
      ? await socket.request<Recipe>('recipes.transferOwner', { id, userId })
      : await rest.put<Recipe>(`/recipes/${id}/owner`, { userId })
    return updateCached(recipe)
  },

  // Name search for the people picker. The server leaves the searching user out.
  searchUsers: async (q: string): Promise<User[]> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<User[]>('users.search', { q })
      : rest.get<{ data: User[] }>(`/users/search?q=${encodeURIComponent(q)}&limit=10`).then((r) => r.data)
  },

  // Own profile (#576): name and picture need the server. Each answer also goes into the offline copy of `me`, so an
  // offline start shows the new name and picture.
  updateMe: async (input: { name: string }): Promise<User> => {
    requireOnline()
    const user = USE_MOCKS
      ? await socket.request<User>('users.updateMe', { input })
      : await rest.patch<User>('/users/me', input)
    // Only GET /users/me carries isAdmin (Backend #602); the cached one keeps it.
    cacheMe((me) => ({ ...user, isAdmin: me.isAdmin }))
    return user
  },
  // Not shrunk: the caller hands in the finished 512 px square (profilePicture.ts). Answers the new hash.
  setProfilePicture: async (image: Blob): Promise<string> => {
    requireOnline()
    const { profilePicture } = USE_MOCKS
      ? await socket.request<{ profilePicture: string }>('users.setProfilePicture', { size: image.size })
      : await rest.putBinary<{ profilePicture: string }>('/users/me/profile-picture', image)
    if (USE_MOCKS) registerMockUserImage(profilePicture, image)
    cacheMe((me) => ({ ...me, profilePicture }))
    return profilePicture
  },
  deleteProfilePicture: async (): Promise<void> => {
    requireOnline()
    await (USE_MOCKS ? socket.request<void>('users.deleteProfilePicture') : rest.del('/users/me/profile-picture'))
    cacheMe((me) => ({ ...me, profilePicture: null }))
  },

  // Groups (#479): recipes and plans are shared with them. Owner and members see one, only the owner changes it.
  // The list comes sorted by name.
  listGroups: (): Promise<Group[]> =>
    USE_MOCKS ? socket.request<Group[]>('groups.list') : rest.get<{ data: Group[] }>('/groups').then((r) => r.data),
  // null for an unknown group or one the user isn't in (the backend's 404); other failures throw.
  getGroup: (id: GroupId): Promise<Group | null> =>
    USE_MOCKS
      ? socket.request<Group | null>('groups.get', { id })
      : rest.get<Group>(`/groups/${id}`).catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 404) return null
          throw e
        }),
  createGroup: async (input: GroupInput): Promise<Group> => {
    requireOnline()
    return USE_MOCKS ? socket.request<Group>('groups.create', { input }) : rest.post<Group>('/groups', input)
  },
  // Absent fields stay as they are; `members` replaces the whole list.
  updateGroup: async (id: GroupId, input: Partial<GroupInput>): Promise<Group> => {
    requireOnline()
    return USE_MOCKS ? socket.request<Group>('groups.update', { id, input }) : rest.put<Group>(`/groups/${id}`, input)
  },
  // A member leaves (#544) and loses the access they had only through the group. 404 (already out) counts as success.
  leaveGroup: async (id: GroupId): Promise<void> => {
    requireOnline()
    await (USE_MOCKS ? socket.request<void>('groups.leave', { id }) : rest.del(`/groups/${id}/members/me`)).catch(
      alreadyLeft,
    )
  },
  // The group's recipe shares go with it; direct shares and other groups' shares stay.
  deleteGroup: async (id: GroupId): Promise<void> => {
    requireOnline()
    return USE_MOCKS ? socket.request<void>('groups.delete', { id }) : rest.del(`/groups/${id}`)
  },

  // The admin page (#603, Backend #602): only for admins (`me.isAdmin`); anyone else gets 403 ADMIN_ONLY. Writes need
  // the server like every other form.
  admin: {
    listUsers: (q: string, page: number): Promise<AdminPage<AdminUser>> =>
      USE_MOCKS ? socket.request<AdminPage<AdminUser>>('admin.users.list', { q, page }) : adminRest.listUsers(q, page),
    updateUser: async (id: UserId, patch: AdminUserPatch): Promise<AdminUser> => {
      requireOnline()
      return USE_MOCKS
        ? socket.request<AdminUser>('admin.users.update', { id, patch })
        : adminRest.updateUser(id, patch)
    },
    resetPassword: async (id: UserId): Promise<{ temporaryPassword: string }> => {
      requireOnline()
      return USE_MOCKS
        ? socket.request<{ temporaryPassword: string }>('admin.users.resetPassword', { id })
        : adminRest.resetPassword(id)
    },
    disableUser: async (id: UserId): Promise<AdminUser> => {
      requireOnline()
      return USE_MOCKS ? socket.request<AdminUser>('admin.users.disable', { id }) : adminRest.disableUser(id)
    },
    enableUser: async (id: UserId): Promise<AdminUser> => {
      requireOnline()
      return USE_MOCKS ? socket.request<AdminUser>('admin.users.enable', { id }) : adminRest.enableUser(id)
    },
    listGroups: (q: string, page: number): Promise<AdminPage<AdminGroup>> =>
      USE_MOCKS
        ? socket.request<AdminPage<AdminGroup>>('admin.groups.list', { q, page })
        : adminRest.listGroups(q, page),
    renameGroup: async (id: GroupId, name: string): Promise<AdminGroup> => {
      requireOnline()
      return USE_MOCKS
        ? socket.request<AdminGroup>('admin.groups.rename', { id, name })
        : adminRest.renameGroup(id, name)
    },
    setGroupMembers: async (id: GroupId, userIds: UserId[]): Promise<AdminGroup> => {
      requireOnline()
      return USE_MOCKS
        ? socket.request<AdminGroup>('admin.groups.members', { id, userIds })
        : adminRest.setGroupMembers(id, userIds)
    },
    setGroupOwner: async (id: GroupId, userId: UserId): Promise<AdminGroup> => {
      requireOnline()
      return USE_MOCKS
        ? socket.request<AdminGroup>('admin.groups.owner', { id, userId })
        : adminRest.setGroupOwner(id, userId)
    },
    deleteGroup: async (id: GroupId): Promise<void> => {
      requireOnline()
      return USE_MOCKS ? socket.request<void>('admin.groups.delete', { id }) : adminRest.deleteGroup(id)
    },
    listInvites: (): Promise<AdminInvite[]> =>
      USE_MOCKS ? socket.request<AdminInvite[]>('admin.invites.list') : adminRest.listInvites(),
    createInvites: async (input: AdminInviteInput): Promise<AdminInvite[]> => {
      requireOnline()
      return USE_MOCKS
        ? socket.request<AdminInvite[]>('admin.invites.create', { input })
        : adminRest.createInvites(input)
    },
    deleteInvite: async (code: string): Promise<void> => {
      requireOnline()
      return USE_MOCKS ? socket.request<void>('admin.invites.delete', { code }) : adminRest.deleteInvite(code)
    },
    // „Zutaten“ (#705): free-text lines by match key, and the use of catalog entries.
    ingredientTexts: (): Promise<AdminIngredientText[]> =>
      USE_MOCKS ? socket.request<AdminIngredientText[]>('admin.ingredients.texts') : adminRest.ingredientTexts(),
    ingredientUsage: (): Promise<AdminIngredientUsage[]> =>
      USE_MOCKS ? socket.request<AdminIngredientUsage[]>('admin.ingredients.usage') : adminRest.ingredientUsage(),
  },

  // The planer (#663, Backend #658). Writes need the network like every other form.
  mealPlan,

  invites,

  // Shopping lists (#822, Backend #659).
  shopping,

  // OCR is the backend's job (#28) and has no endpoint yet: REST answers an empty result at once, so the review view
  // becomes a manual form (ADR 0003, DemoHint 'recognizeRecipe'). The mock only needs to know a photo came in.
  recognizeRecipe: (image: Blob): Promise<RecognizedRecipe> =>
    USE_MOCKS
      ? socket.request<RecognizedRecipe>('recipes.recognize', { type: image.type, size: image.size })
      : Promise.resolve({ name: '', ingredients: [], steps: [] }),

  // Every upload path goes through here, so every photo is shrunk first (#524); callers keep their spinner meanwhile.
  uploadImage: async (file: Blob): Promise<UploadedImage> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<UploadedImage>('images.upload')
      : rest.postBinary<UploadedImage>('/images', await shrinkImage(file))
  },
  // An upload the editor dropped before it was ever saved (#555). Offline, or with changes still waiting to go up (a
  // queued save may name the image), nothing is deleted: the server's orphan cleanup takes those after its grace
  // period. The server keeps an image that is still referenced and answers 404 for someone else's.
  deleteImage: async (hash: Hash): Promise<void> => {
    const userId = currentUserId()
    if (userId !== null && offlineEnabled()) await ensureQueueLoaded(userId)
    if (isOffline() || navigator.onLine === false || pendingRecipeIds().size > 0) return
    return USE_MOCKS ? socket.request<void>('images.delete', { hash }) : rest.del(`/images/${hash}`)
  },
}

async function shareRecipe(
  id: RecipeId,
  mock: () => Promise<RecipeMembers>,
  put: () => Promise<RecipeMembers>,
): Promise<RecipeMembers> {
  requireOnline()
  const members = await (USE_MOCKS ? mock() : put())
  const userId = currentUserId()
  if (userId !== null && offlineEnabled()) inBackground(patchCachedRecipe(userId, id, members).catch(ignore))
  return members
}

// One after another: a name and a picture saved together would otherwise each read the old copy, and the later write
// would drop the other change.
let meCacheWrites: Promise<unknown> = Promise.resolve()
function cacheMe(change: (me: User) => User): void {
  const userId = currentUserId()
  if (userId === null || !offlineEnabled()) return
  meCacheWrites = meCacheWrites
    .then(() => readCatalog<User>(userId, 'me'))
    .then((me) => me && writeCatalog(userId, 'me', change(me)))
    .catch(ignore)
  inBackground(meCacheWrites)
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

// Stub data is keyed by the real id once a recipe created offline is uploaded. A temp id can have its real one before
// the alias map is loaded (upload, then reload), so that is waited for; an unusable IndexedDB must not fail a note or
// comment read, the id then stays as it is. `use` runs in the same step as the lookup: an upload landing in between
// would leave a write under the temp id after its data moved.
function withStubId<T>(id: RecipeId, use: (id: RecipeId) => T | PromiseLike<T>): Promise<T> {
  const userId = isTempId(id) ? currentUserId() : null
  const loaded = userId === null ? null : ensureQueueLoaded(userId)?.catch(() => {})
  return Promise.resolve(loaded).then(() => use(resolveRecipeId(id)))
}

function writeRating(id: RecipeId, rating: number | null): Promise<Recipe> {
  const resolved = resolveRecipeId(id)
  return writeOrQueue(
    { recipeIds: [resolved] },
    () =>
      USE_MOCKS
        ? (liveWrite.setRating(resolved, rating) as Promise<Recipe>).then(updateCached)
        : liveWrite.setRating(resolved, rating).then(() => refetchAfterRating(resolved)),
    (userId) => queueRating(userId, resolved, rating),
  )
}

// REST answers the rating, not the recipe. It is saved by then, so a failed refetch must not read as a failed save.
function refetchAfterRating(id: RecipeId): Promise<Recipe> {
  return afterSave(pendingSaveForEither(id), () => readRecipe(id, { opened: false })).catch(() => {
    throw new Error('Gespeichert – die Anzeige aktualisiert sich nach dem Neuladen')
  })
}

export type { PaginatedRecipes } from './protocol'
export type { AuthEvent, AuthListener, AuthSession, SignedOutReason } from './auth'
export { ApiError } from './http'
