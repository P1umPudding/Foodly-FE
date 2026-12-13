import { SocketClient } from './socket'
import { rest, collectPages } from './rest'
import * as session from './auth'
import type { AuthListener, AuthSession, SessionEnd } from './auth'
import type { RecipeComment } from './comments'
import { resetTagIconCache } from './assets'
import { previewToRecipe } from './adapters'
import {
  dropTempStubData,
  isStubbed,
  mergeMyRating,
  moveTempStubData,
  mergeStubNutrition,
  setStubUser,
  sortByRating,
  writeMyRating,
  writeStubNutrition,
} from './stubs'
import { assertRating } from './views'
import { NetworkError } from './http'
import { afterSave, allPendingSaves, pendingSaveFor } from './pendingSaves'
import { PAGE_SIZE, applyQuery } from '../list/query'
import {
  cacheRecipe,
  claimOfflineCache,
  clearOfflineCache,
  enforceOfflineLimits,
  isOffline,
  isRecipePinned,
  listCachedRecipes,
  loadNativeOfflineSettings,
  loadOfflineSettings,
  markReachable,
  offlineEnabled,
  readCachedRecipe,
  readCatalog,
  removeCachedRecipe,
  serial,
  subscribeOffline,
  withOfflineFallback,
  writeCatalog,
} from './offline'
import { cacheRecipeImages, offlineImageUrl } from './offline/images'
import { canUpload, readSyncedAt, syncOffline } from './offline/sync'
import { onConnectionTypeChange } from '../native/network'
import {
  enqueue,
  ensureQueueLoaded,
  dismissConflict,
  flushQueue,
  hasPendingOps,
  isTempId,
  nextTempId,
  onQueueEvent,
  onTempIdResolved,
  queueConflicts,
  queueState,
  resetQueueState,
  resolveRecipeId,
  subscribeConflicts,
  subscribeQueue,
  tempIdFor,
  type NewOp,
  type UploadDeps,
} from './offline/queue'
import { toLocalRecipe } from './offline/localRecipe'
import { errorStatus, isConflictError, isGoneError, isRemovedError } from './offline/conflicts'
import type {
  CategoryInput,
  CategoryOrderInput,
  CategoryRecipesInput,
  CreateRecipe,
  Group,
  GroupId,
  Ingredient,
  Nutrition,
  PaginatedRecipes,
  PaginatedResponse,
  Recipe,
  RecipeId,
  RecipePreview,
  RecipeSearchQuery,
  Tag,
  RecognizedRecipe,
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

// Stub data (rating, note, comments) of a recipe created offline follows it to the real id (#452) and goes with the
// offline store, whose temp-id counter starts again at -1.
onTempIdResolved(moveTempStubData)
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
  // Caches go first, so listeners reacting to the sign-out already see them empty (the subscription
  // above resets them once more; harmless).
  signOut: (): Promise<void> => {
    if (USE_MOCKS) return Promise.resolve()
    resetSessionCaches()
    inBackground(clearOfflineCache(resetOfflineState).catch(() => {}))
    return session.signOut()
  },
}

// Outside `foodly`, which holds only requests (tests spy on all of them).
export const groupsSupported = USE_MOCKS

// The plain fetchers without the offline cache; the sync uses them directly.
const live = {
  me: (): Promise<User> => (USE_MOCKS ? socket.request<User>('me') : rest.get<User>('/users/me')),
  listTags: (): Promise<Tag[]> =>
    USE_MOCKS ? socket.request<Tag[]>('tags.list') : rest.get<PaginatedResponse<Tag>>('/tags').then((r) => r.data),
  listIngredients: (): Promise<Ingredient[]> =>
    USE_MOCKS
      ? socket.request<Ingredient[]>('ingredients.list')
      : rest.get<PaginatedResponse<Ingredient>>('/ingredients').then((r) => r.data),
  listCategories: (): Promise<UserCategory[]> =>
    USE_MOCKS
      ? socket.request<UserCategory[]>('categories.list')
      : collectPages((page) => rest.get<PaginatedResponse<UserCategory>>(`/categories?page=${page}&limit=100`)),
  getRecipe: (id: RecipeId): Promise<Recipe> =>
    USE_MOCKS
      ? socket.request<Recipe>('recipes.get', { id })
      : rest
          .get<Recipe>(`/recipes/${id}`)
          .then(withStubData)
          .then((r) => {
            // Feeds the glossary's "only my recipes" filter (myUnits.ts); never delays or breaks the read.
            void import('./myUnits').then((m) => m.recordMyUnits(r)).catch(ignore)
            return r
          }),
}

// The plain writes; the upload replays queued changes through them.
const liveWrite = {
  createRecipe: (input: CreateRecipe): Promise<Recipe> =>
    USE_MOCKS ? socket.request<Recipe>('recipes.create', { input }) : rest.post<Recipe>('/recipes', input),
  updateRecipe: (id: RecipeId, input: CreateRecipe): Promise<Recipe> =>
    USE_MOCKS ? socket.request<Recipe>('recipes.update', { id, input }) : rest.put<Recipe>(`/recipes/${id}`, input),
  deleteRecipe: (id: RecipeId): Promise<void> =>
    USE_MOCKS ? socket.request<void>('recipes.delete', { id }) : rest.del(`/recipes/${id}`),
  setCategoryRecipes: (id: UserCategoryId, recipeIds: RecipeId[]): Promise<UserCategory> =>
    USE_MOCKS
      ? socket.request<UserCategory>('categories.setRecipes', { id, recipeIds })
      : rest.put<UserCategory>(`/categories/${id}/recipes`, { recipeIds } satisfies CategoryRecipesInput),
}

const uploadDeps: UploadDeps = {
  ...liveWrite,
  // REST ratings are a localStorage stub and never queued.
  setRating: USE_MOCKS
    ? (id, rating) =>
        rating === null ? socket.request('ratings.clear', { id }) : socket.request('ratings.set', { id, rating })
    : undefined,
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

const catalogRead = <T>(name: string, read: () => Promise<T>) =>
  offlineRead(
    read,
    (userId) => readCatalog<T>(userId, name),
    (userId, value) => writeCatalog(userId, name, value),
  )

// REST only: stub data (own rating, imported nutrition) lives in localStorage, newer than any cached copy.
function withStubData(recipe: Recipe): Recipe {
  if (USE_MOCKS) return recipe
  const rated = isStubbed('ratings') ? mergeMyRating(recipe) : recipe
  return isStubbed('nutrition') ? mergeStubNutrition(rated) : rated
}
const withLocalRating = withStubData

const limitBytes = () => loadOfflineSettings().limitMb * 1_000_000

// Opening a recipe caches it; images follow in the background and re-measure the entry when they're stored.
async function cacheOpenedRecipe(userId: number, recipe: Recipe): Promise<void> {
  await cacheRecipe(userId, recipe, { opened: true })
  await enforceOfflineLimits(limitBytes())
  inBackground(storeImagesOf(userId, recipe))
}

function storeImagesOf(userId: number, recipe: Recipe): Promise<void> {
  return cacheRecipeImages(recipe)
    .then(() => cacheRecipe(userId, recipe, { onlyIfCached: true }))
    .then(() => enforceOfflineLimits(limitBytes()))
    .catch(ignore)
}

async function cachedSearch(userId: number, query: RecipeSearchQuery, page: number): Promise<PaginatedRecipes> {
  if (page > 1) return { items: [], cursor: null }
  let recipes = await listCachedRecipes(userId)
  const wanted = query.filters?.categories ?? []
  if (wanted.length) {
    const categories = (await readCatalog<UserCategory[]>(userId, 'categories')) ?? []
    recipes = recipes.filter((r) => categories.some((c) => wanted.includes(c.id) && c.recipes.includes(r.id)))
  }
  return { items: applyQuery(recipes.map(withLocalRating), query, userId), cursor: null }
}

// Writes keep an existing offline copy current; they never add one.
function updateCached(fromServer: Recipe): Recipe {
  // A PUT response has no stub data; caching it bare would drop the imported nutrition offline.
  const recipe = withStubData(fromServer)
  const userId = currentUserId()
  if (userId !== null && offlineEnabled())
    inBackground(cacheRecipe(userId, recipe, { onlyIfCached: true }).catch(ignore))
  return recipe
}

async function upload(): Promise<boolean> {
  const userId = currentUserId()
  if (userId === null || !(await canUpload())) return false
  return flushQueue(userId, uploadDeps)
}

// Image upload, copy and category changes aren't queued (#356): offline they fail with a clear message.
function requireOnline(): void {
  if (isOffline()) throw new Error('Offline nicht möglich')
}

// With offline mode on, a write goes to the queue when there's no network, when the live call fails at the network
// level, or when the recipe (or category) already has changes waiting, so a live call can't overtake them. The
// queued path answers with the local result at once; the upload follows when the settings allow.
async function writeOrQueue<T>(
  { recipeIds, categoryId, signal }: { recipeIds: RecipeId[]; categoryId?: UserCategoryId; signal?: AbortSignal },
  live: () => Promise<T>,
  queued: (userId: number) => Promise<T>,
): Promise<T> {
  const userId = currentUserId()
  if (userId === null || !offlineEnabled()) {
    signal?.throwIfAborted()
    return live()
  }
  await ensureQueueLoaded(userId)
  const mustQueue = isOffline() || recipeIds.some(isTempId) || hasPendingOps(recipeIds, categoryId)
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

async function queueRecipeWrite(
  userId: number,
  id: RecipeId,
  input: CreateRecipe,
  op: NewOp,
  signal?: AbortSignal,
): Promise<Recipe> {
  const [base, ingredients] = await Promise.all([
    readCachedRecipe(userId, id),
    readCatalog<Ingredient[]>(userId, 'ingredients'),
  ])
  // The op may land under the real id if the recipe's create finished uploading meanwhile; the copy follows it.
  const queuedAs = (await enqueue(userId, op, signal)) ?? id
  const recipe = toLocalRecipe(
    queuedAs,
    input,
    base ?? (await readCachedRecipe(userId, queuedAs)),
    ingredients ?? [],
    userId,
  )
  await cacheRecipe(userId, recipe)
  return recipe
}

async function queueRating(userId: number, id: RecipeId, rating: number | null): Promise<Recipe> {
  const base = await readCachedRecipe(userId, id)
  if (!base) throw new Error('Offline nicht verfügbar')
  const others = base.rating.filter((r) => r.user !== userId)
  const recipe = { ...base, rating: rating === null ? others : [...others, { user: userId, rating }] }
  await enqueue(userId, { kind: 'rating', id, rating })
  await cacheRecipe(userId, recipe)
  return recipe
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
async function readRecipe(id: RecipeId, { opened = true }: { opened?: boolean } = {}): Promise<Recipe> {
  const userId = currentUserId()
  if (userId !== null && offlineEnabled()) {
    const loading = ensureQueueLoaded(userId)
    if (loading) await loading
    const resolved = resolveRecipeId(id)
    if (isTempId(resolved) || hasPendingOps([resolved])) {
      const cached = await readCachedRecipe(userId, resolved)
      if (!cached) throw new Error('Offline nicht verfügbar')
      return withLocalRating(cached)
    }
    id = resolved
  }
  return offlineRead(
    () => live.getRecipe(id),
    (userId) => readCachedRecipe(userId, id).then((r) => r && withLocalRating(r)),
    opened ? cacheOpenedRecipe : (userId, recipe) => cacheRecipe(userId, recipe, { onlyIfCached: true }),
  )
}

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
    await cacheRecipe(userId, recipe, { pinned })
    await enforceOfflineLimits(limitBytes())
    if (pinned) inBackground(storeImagesOf(userId, recipe))
  },
  syncedAt: (): Promise<number | undefined> => {
    const userId = currentUserId()
    return userId === null ? Promise.resolve(undefined) : readSyncedAt(userId).catch(() => undefined)
  },
  queueState,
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
  // Resolves once the waiting changes and the temp-id aliases of the signed-in user are known.
  loadQueue: async (): Promise<void> => {
    const userId = currentUserId()
    if (userId !== null) await ensureQueueLoaded(userId)
  },
  // „Cache leeren“: recipes, images and waiting changes of this device.
  clear: () => clearOfflineCache(resetOfflineState),
  sync: () => {
    const userId = currentUserId()
    if (userId === null) return Promise.resolve('skipped' as const)
    return syncOffline(userId, {
      upload,
      getRecipe: live.getRecipe,
      isRemoved: USE_MOCKS ? (e) => isRemovedError(e) || isMockNotFound(e) : isRemovedError,
      catalogs: {
        me: live.me,
        tags: live.listTags,
        ingredients: live.listIngredients,
        categories: live.listCategories,
      },
    })
  },
}

// Reads and writes go over REST; with VITE_MOCK=1 (opt-in; Skaile preview default)
// everything goes through the socket's mock responder instead.
export const foodly = {
  auth,
  offline,
  // An offline `me` still sets the stub user, so the rating stub keeps merging.
  me: (): Promise<User> =>
    USE_MOCKS
      ? catalogRead('me', live.me)
      : catalogRead('me', live.me).then(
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
  listCategories: (): Promise<UserCategory[]> => catalogRead('categories', live.listCategories),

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

  // Queued offline; the cached categories catalog takes the new list at once.
  setCategoryRecipes: (id: UserCategoryId, recipeIds: RecipeId[]): Promise<UserCategory> => {
    const ids = recipeIds.map(resolveRecipeId)
    return writeOrQueue(
      { recipeIds: ids, categoryId: id },
      () => liveWrite.setCategoryRecipes(id, ids),
      async (userId) => {
        const categories = (await readCatalog<UserCategory[]>(userId, 'categories')) ?? []
        const current = categories.find((c) => c.id === id)
        if (!current) throw new Error('Offline nicht verfügbar')
        const updated = { ...current, recipes: ids }
        await enqueue(userId, { kind: 'categoryRecipes', categoryId: id, recipeIds: ids })
        await writeCatalog(
          userId,
          'categories',
          categories.map((c) => (c.id === id ? updated : c)),
        )
        return updated
      },
    )
  },

  // The backend answers the new orders ({ data: [{ id, order }] }); the caller already knows them.
  reorderCategories: async (ids: UserCategoryId[]): Promise<void> => {
    requireOnline()
    return USE_MOCKS
      ? socket.request<void>('categories.reorder', { categoryIds: ids })
      : rest.put('/categories/order', { categoryIds: ids } satisfies CategoryOrderInput).then(() => undefined)
  },

  // Reads wait for an editor save still in flight (see pendingSaves.ts).
  searchRecipes: (query: RecipeSearchQuery, page: number): Promise<PaginatedRecipes> =>
    afterSave(allPendingSaves(), () =>
      offlineRead(
        () =>
          USE_MOCKS
            ? socket.request<PaginatedRecipes>('recipes.search', { query, page })
            : rest
                .post<PaginatedResponse<RecipePreview>>(
                  `/recipes/search?page=${page}&limit=${PAGE_SIZE}`,
                  serverQuery(query),
                )
                .then((res) => ({
                  items: res.data.map(previewToRecipe),
                  cursor: res.cursor ? Number(res.cursor) : null,
                }))
                .then((page) => (isStubbed('ratings') ? withStubRatings(page, query) : page))
                .then((page) => (query.sort?.field === 'updatedAt' ? sortPage(page, query) : page)),
        (userId) => cachedSearch(userId, query, page),
        // Search results are previews, not full recipes: nothing to cache.
        () => Promise.resolve(),
      ),
    ),

  getRecipe: (id: RecipeId): Promise<Recipe> => afterSave(pendingSaveForEither(id), () => readRecipe(id)),

  // REST branch is a localStorage stub until Backend #11 routes ratings
  // (PUT|DELETE /recipes/{id}/ratings/me); it resolves to the re-merged recipe.
  setMyRating: (id: RecipeId, rating: number): Promise<Recipe> =>
    USE_MOCKS
      ? writeOrQueue(
          { recipeIds: [resolveRecipeId(id)] },
          () => socket.request<Recipe>('ratings.set', { id: resolveRecipeId(id), rating }).then(updateCached),
          (userId) => queueRating(userId, resolveRecipeId(id), rating),
        )
      : Promise.resolve()
          .then(() => {
            assertRating(rating)
            return withStubId(id, (rid) => writeMyRating(rid, rating))
          })
          .then(() => refetchAfterStubWrite(id)),

  // Private note per user and recipe. No backend endpoint yet: the REST branch is a localStorage stub.
  // URL import (#358): the page as text, from the device until the backend can fetch it (#28). Lazy, not in the entry chunk.
  fetchRecipePage: (url: string, signal?: AbortSignal): Promise<string> =>
    import('./importPage').then((m) => m.fetchRecipePage(url, signal)),

  // The recipe image of a URL import (#394): downloaded on the device, then uploaded like a picked photo. Mock mode
  // fetches nothing and stores a mock upload. A result the caller no longer wants (signal aborted) is not uploaded.
  importImage: async (url: string, signal: AbortSignal): Promise<UploadedImage> => {
    requireOnline()
    if (USE_MOCKS) return foodly.uploadImage(new Blob([], { type: 'image/jpeg' }))
    const blob = await import('./importPage').then((m) => m.fetchImportImage(url, signal))
    signal.throwIfAborted()
    return foodly.uploadImage(blob)
  },

  // Nutrition from an import, saved once right after Anlegen (the backend doesn't take it yet: REST stub). A recipe
  // created offline has only a temp id until the upload: skipped then.
  saveImportedNutrition: async (id: RecipeId, nutrition: Nutrition): Promise<'saved' | 'skipped'> => {
    if (isTempId(id)) return 'skipped'
    if (USE_MOCKS) await socket.request<void>('recipes.setNutrition', { id, nutrition })
    else writeStubNutrition(id, nutrition)
    return 'saved'
  },

  getMyNote: (id: RecipeId): Promise<string> =>
    USE_MOCKS
      ? withStubId(id, (rid) => socket.request<string>('myNote.get', { id: rid }))
      : import('./myNotes').then((m) => withStubId(id, m.readMyNote)),
  setMyNote: (id: RecipeId, text: string): Promise<void> =>
    USE_MOCKS
      ? withStubId(id, (rid) => settleMockTempWrite(rid, socket.request<void>('myNote.set', { id: rid, text })))
      : import('./myNotes').then((m) => withStubId(id, (rid) => m.writeMyNote(rid, text))),
  // Units of the user's own recipes, for the glossary. No backend source yet (#379): REST is a stub (myUnits.ts).
  listMyUnits: (): Promise<string[]> =>
    USE_MOCKS ? socket.request<string[]>('units.mine') : import('./myUnits').then((m) => m.readMyUnits()),
  // Public comments. No backend endpoint yet (#371): the REST branch is a localStorage stub (comments.ts).
  listComments: (id: RecipeId): Promise<RecipeComment[]> =>
    USE_MOCKS
      ? withStubId(id, (rid) => socket.request<RecipeComment[]>('comments.list', { id: rid }))
      : import('./comments').then((m) => withStubId(id, m.readComments)),
  addComment: (id: RecipeId, text: string): Promise<RecipeComment> =>
    USE_MOCKS
      ? withStubId(id, (rid) =>
          settleMockTempWrite(rid, socket.request<RecipeComment>('comments.add', { id: rid, text })),
        )
      : import('./comments').then((m) => withStubId(id, (rid) => m.addMyComment(rid, text))),
  // `recipeOwner` only feeds the REST stub's permission check; the mock looks the owner up itself.
  deleteComment: (id: RecipeId, commentId: string, recipeOwner: UserId): Promise<void> =>
    USE_MOCKS
      ? withStubId(id, (rid) => socket.request<void>('comments.delete', { id: rid, commentId }))
      : import('./comments').then((m) => withStubId(id, (rid) => m.deleteMyComment(rid, commentId, recipeOwner))),
  clearMyRating: (id: RecipeId): Promise<Recipe> =>
    USE_MOCKS
      ? writeOrQueue(
          { recipeIds: [resolveRecipeId(id)] },
          () => socket.request<Recipe>('ratings.clear', { id: resolveRecipeId(id) }).then(updateCached),
          (userId) => queueRating(userId, resolveRecipeId(id), null),
        )
      : withStubId(id, (rid) => writeMyRating(rid, null)).then(() => refetchAfterStubWrite(id)),

  copyRecipe: async (id: RecipeId): Promise<Recipe> => {
    requireOnline()
    const source = resolveRecipeId(id)
    return USE_MOCKS
      ? socket.request<Recipe>('recipes.copy', { id: source })
      : rest.post<Recipe>(`/recipes/${source}/copy`)
  },

  deleteRecipe: (id: RecipeId): Promise<void> => {
    const resolved = resolveRecipeId(id)
    const dropCopy = () => {
      const userId = currentUserId()
      if (userId !== null) inBackground(removeCachedRecipe(userId, resolved).catch(ignore))
      if (!USE_MOCKS) void import('./myUnits').then((m) => m.forgetMyUnits(resolved)).catch(ignore)
    }
    return writeOrQueue(
      { recipeIds: [resolved] },
      () => liveWrite.deleteRecipe(resolved).then(dropCopy),
      async (userId) => {
        const name = (await readCachedRecipe(userId, resolved))?.name
        await enqueue(userId, { kind: 'delete', id: resolved, name })
        await removeCachedRecipe(userId, resolved)
        if (!USE_MOCKS) void import('./myUnits').then((m) => m.forgetMyUnits(resolved)).catch(ignore)
      },
    )
  },

  listTags: (): Promise<Tag[]> => catalogRead('tags', live.listTags),

  listIngredients: (): Promise<Ingredient[]> => catalogRead('ingredients', live.listIngredients),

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

  // `signal` drops a save its caller no longer wants (the editor after a conflict, #427) as long as it hasn't left
  // yet: before the PUT, or before it changes the queue. A PUT already sent runs on.
  updateRecipe: (id: RecipeId, input: CreateRecipe, { signal }: { signal?: AbortSignal } = {}): Promise<Recipe> => {
    const resolved = resolveRecipeId(id)
    return writeOrQueue(
      { recipeIds: [resolved], signal },
      () => liveWrite.updateRecipe(resolved, input).then(updateCached),
      (userId) => queueRecipeWrite(userId, resolved, input, { kind: 'update', id: resolved, input }, signal),
    )
  },

  // Groups have no backend yet (backend #13, plan.md B12) and creating them is out of scope, so there's no stub:
  // REST has none. The UI checks groupsSupported and shows a "coming soon" placeholder instead.
  listGroups: (): Promise<Group[]> => (USE_MOCKS ? socket.request<Group[]>('groups.list') : Promise.resolve([])),
  // null for an unknown group or one the user isn't in.
  getGroup: (id: GroupId): Promise<Group | null> =>
    USE_MOCKS ? socket.request<Group | null>('groups.get', { id }) : Promise.resolve(null),

  // OCR is the backend's job (#28) and has no endpoint yet: REST answers an empty result at once, so the review view
  // becomes a manual form (ADR 0003, DemoHint 'recognizeRecipe'). The mock only needs to know a photo came in.
  recognizeRecipe: (image: Blob): Promise<RecognizedRecipe> =>
    USE_MOCKS
      ? socket.request<RecognizedRecipe>('recipes.recognize', { type: image.type, size: image.size })
      : Promise.resolve({ name: '', ingredients: [], steps: [] }),

  uploadImage: async (file: Blob): Promise<UploadedImage> => {
    requireOnline()
    return USE_MOCKS ? socket.request<UploadedImage>('images.upload') : rest.postBinary<UploadedImage>('/images', file)
  },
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

// Mock only: the mock handler writes after its delay, so an upload in between leaves the write under the temp id. It
// is the newest write, so it moves over whatever the upload moved.
function settleMockTempWrite<T>(id: RecipeId, write: Promise<T>): Promise<T> {
  return write.then((result) => {
    const realId = resolveRecipeId(id)
    const userId = currentUserId()
    if (realId !== id && userId !== null) moveTempStubData(userId, id, realId)
    return result
  })
}

// The write already landed in localStorage; a failed refetch must not read as
// a failed save.
function refetchAfterStubWrite(id: RecipeId): Promise<Recipe> {
  return afterSave(pendingSaveForEither(id), () => readRecipe(id, { opened: false })).catch(() => {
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
