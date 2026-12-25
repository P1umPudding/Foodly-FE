// Loads the app-wide lookup catalogs (tags, current user, ingredients, categories) at
// startup; users are fetched on demand (useUser). Tag *images* are never bulk-loaded —
// Tag.svg is only a hash; the image would be fetched lazily per tag when actually rendered.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Loader } from '@postxl/ui-components'
import { foodly } from '../api'
import { useRequest } from '../hooks/useRequest'
import { ErrorState } from '../components/StateCard'
import { toError } from '../lib/toError'
import type {
  Ingredient,
  IngredientId,
  RecipeId,
  Tag,
  TagId,
  User,
  UserCategory,
  UserCategoryId,
  UserId,
} from '../api/protocol'
import { findTag } from '../api/tags'
import { userErrorText } from '../lib/errorMessage'
import { onAppResume } from '../native/appState'
import { ListedRecipesContext } from './listedRecipes'

// 'loading' only on the first load and while a retry runs.
export type CatalogStatus = 'loading' | 'ready' | 'error'
export type CategoriesStatus = CatalogStatus

type TagCatalog = {
  byId: Record<TagId, Tag>
  // Server order (most used first, #568), then the tags created on this device that the server doesn't list yet.
  list: Tag[]
  status: CatalogStatus
  retry: () => void
  // A free tag the editor created, or a server hit the list doesn't hold (#700): known everywhere at once, before any
  // save. Returns the tag the catalog now holds under that name (an existing one when it matches case-insensitively).
  add: (tag: TagId | Tag) => Tag
  // Drops a tag created on this device again (removed before any save, or swapped for „Meinst du …?“), so a typo
  // doesn't linger in suggestions and filters. Server tags stay.
  forget: (name: TagId) => void
  // Reloads in the background: the loaded list stays until the answer, and a failure keeps it.
  refresh: () => void
  // Whether any of these was created on this device and isn't listed by the server yet.
  hasLocal: (ids: readonly TagId[]) => boolean
}

type Catalog = {
  tags: TagCatalog
  users: { byId: Record<UserId, User>; missing: ReadonlySet<UserId>; request: (id: UserId) => void }
  me: User | null
  setMe: (change: (me: User) => User) => void
  ingredients: { byId: Record<IngredientId, Ingredient>; status: CatalogStatus; retry: () => void }
  categories: { list: UserCategory[]; status: CategoriesStatus; error: Error | null; retry: () => void }
  refreshCategories: () => void
  categoryWriter: CategoryWriter
}

type CategoryWriter = {
  patch: (change: (list: UserCategory[]) => UserCategory[]) => boolean
  reorder: (ids: UserCategoryId[]) => Promise<void>
  refresh: () => void
}

type CategoriesState = { list: UserCategory[]; status: CategoriesStatus; error: Error | null }

const CatalogContext = createContext<Catalog | null>(null)

// A list with recipes the categories don't know reloads them at most this often (#636).
export const UNKNOWN_RECIPE_REFRESH_MS = 30_000
const COALESCE_MS = 2_000

function indexBy<T, K extends string | number>(rows: T[] | null, key: (t: T) => K): Record<K, T> {
  const out = {} as Record<K, T>
  for (const row of rows ?? []) out[key(row)] = row
  return out
}

// Shared by the shell's sidebar and the list, so it is fetched once at startup instead of on every list
// mount. A recipe mutation that changes category membership (create, copy, delete) calls `refresh`, which
// reloads in the background: the old list stays (status 'ready') until the new one arrives, and a failed
// refresh keeps it. Only the first load and `retry` report 'loading'. A response never replaces a newer one
// that already arrived. A failure only counts once no other call is still in flight (that one may yet
// succeed) and never replaces a loaded list.
// Writes (useCategoryActions) patch the list locally; a patch outranks every load still in flight, which is then
// started again so a membership change it carried isn't lost. Reorders are optimistic and run one after another;
// while one is pending, loads that land get its order. A load the server answered before the PUT committed but
// that lands after it still shows the old order until the next load (needs a concurrent copy/delete; accepted).
// Changes made elsewhere (another device, a share, an import) reach the list without a restart (#636): the app coming
// back to the foreground, `online` and a finished offline sync reload in the background unless a load is running
// already, and so does a recipe list holding ids that no category and no earlier report knows (throttled).
function useCategoriesState() {
  const [state, setState] = useState<CategoriesState>({ list: [], status: 'loading', error: null })
  // Writes read the list synchronously; a ref written during render would lag behind a setState not rendered yet.
  const current = useRef(state)
  const commit = useCallback((next: CategoriesState) => {
    current.current = next
    setState(next)
  }, [])
  const latest = useRef(0)
  const applied = useRef(0)
  const inFlight = useRef(new Set<number>())
  const mounted = useRef(false)
  const pendingOrder = useRef<UserCategoryId[] | null>(null)
  const reorderQueue = useRef<Promise<void>>(Promise.resolve())
  const reorderSeq = useRef(0)
  const reordersPending = useRef(0)
  // The last order the server accepted, to roll back to when the latest reorder fails.
  const confirmedOrder = useRef(new Map<UserCategoryId, number | null>())
  // Listed recipes in no category even after a reload they caused: really uncategorised ones.
  const seenUncategorised = useRef(new Set<RecipeId>())
  const lastUnknownRefresh = useRef<number | null>(null)
  const lastStart = useRef(0)

  const load = useCallback(
    (mode: 'initial' | 'background', uncategorised: readonly RecipeId[] = []) => {
      if (!mounted.current) return
      const mine = ++latest.current
      inFlight.current.add(mine)
      lastStart.current = Date.now()
      if (mode === 'initial') commit({ list: [], status: 'loading', error: null })
      foodly
        .listCategories()
        .then((list) => {
          inFlight.current.delete(mine)
          // Only an answer that is shown covers the ids: a dropped one may have lost to a local patch whose own
          // reload then fails, and the next list must still ask for them.
          if (mine <= applied.current) return
          for (const id of uncategorised) seenUncategorised.current.add(id)
          applied.current = mine
          const order = pendingOrder.current
          commit({ list: order ? withOrder(list, order) : list, status: 'ready', error: null })
        })
        .catch((error: unknown) => {
          inFlight.current.delete(mine)
          if (mine <= applied.current || inFlight.current.size > 0) return
          if (current.current.status !== 'ready') commit({ list: [], status: 'error', error: toError(error) })
        })
    },
    [commit],
  )

  useEffect(() => {
    // Calls from before a (StrictMode) remount must not land.
    const seen = applied
    const pending = inFlight.current
    seen.current = latest.current
    pending.clear()
    mounted.current = true
    load('initial')
    return () => {
      mounted.current = false
      seen.current = Number.MAX_SAFE_INTEGER // unmounted: drop whatever is still in flight
    }
  }, [load])

  const refresh = useCallback(() => load('background'), [load])
  const retry = useCallback(() => load('initial'), [load])

  // Not during the first load or a retry. A load started just before is taken as covering the trigger: a resume
  // usually fires `visibilitychange` too. One started earlier may hold the state from before the app was away, so it
  // doesn't count.
  const refreshIfIdle = useCallback(() => {
    if (current.current.status === 'loading') return
    if (inFlight.current.size > 0 && Date.now() - lastStart.current < COALESCE_MS) return
    load('background')
  }, [load])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshIfIdle()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', refreshIfIdle)
    const stopResume = onAppResume(refreshIfIdle)
    const stopSynced = foodly.offline.onSynced(refreshIfIdle)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', refreshIfIdle)
      stopResume()
      stopSynced()
    }
  }, [refreshIfIdle])

  // Ids caught by the throttle stay unknown, so the first list after it reloads for them.
  const noteListed = useCallback(
    (ids: readonly RecipeId[]) => {
      if (!mounted.current || current.current.status !== 'ready') return
      const inCategory = new Set(current.current.list.flatMap((c) => c.recipes))
      // Temp ids (offline-created, negative) aren't on the server yet; the upload reloads for them.
      const unknown = ids.filter((id) => id > 0 && !inCategory.has(id) && !seenUncategorised.current.has(id))
      if (unknown.length === 0) return
      const now = Date.now()
      if (lastUnknownRefresh.current !== null && now - lastUnknownRefresh.current < UNKNOWN_RECIPE_REFRESH_MS) return
      lastUnknownRefresh.current = now
      load('background', unknown)
    },
    [load],
  )

  // false = nothing patched (not loaded, or unmounted).
  const patch = useCallback(
    (change: (list: UserCategory[]) => UserCategory[]): boolean => {
      if (!mounted.current || current.current.status !== 'ready') return false
      const dropped = inFlight.current.size > 0
      applied.current = Math.max(applied.current, latest.current)
      commit({ ...current.current, list: change(current.current.list) })
      if (dropped) load('background')
      return true
    },
    [commit, load],
  )

  const reorder = useCallback(
    async (ids: UserCategoryId[]): Promise<void> => {
      const before = new Map(current.current.list.map((c) => [c.id, c.order]))
      if (!patch((list) => withOrder(list, ids))) throw new Error('Kategorien sind noch nicht geladen')
      if (reordersPending.current === 0) confirmedOrder.current = before
      reordersPending.current++
      const mine = ++reorderSeq.current
      pendingOrder.current = ids
      const call = reorderQueue.current.then(() => foodly.reorderCategories(ids))
      reorderQueue.current = call.catch(() => {})
      try {
        await call
        ids.forEach((id, index) => confirmedOrder.current.set(id, index))
      } catch (error) {
        // An earlier failure with later reorders queued changes nothing: the latest one decides.
        if (mine === reorderSeq.current) {
          pendingOrder.current = null
          if (!patch((list) => withOrders(list, confirmedOrder.current))) refresh()
        }
        throw error
      } finally {
        reordersPending.current--
        if (mine === reorderSeq.current) pendingOrder.current = null
      }
    },
    [patch, refresh],
  )

  const writer = useMemo<CategoryWriter>(() => ({ patch, reorder, refresh }), [patch, reorder, refresh])
  return { ...state, refresh, retry, writer, noteListed }
}

// Ids the map doesn't know keep their order; sorted like GET /categories (order, then id).
function withOrders(list: UserCategory[], orders: Map<UserCategoryId, number | null>): UserCategory[] {
  return list
    .map((c) => (orders.has(c.id) ? { ...c, order: orders.get(c.id) ?? null } : c))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id - b.id)
}

function withOrder(list: UserCategory[], ids: UserCategoryId[]): UserCategory[] {
  return withOrders(list, new Map(ids.map((id, index) => [id, index])))
}

// Names for owners, editors and raters. useUser reports ids it doesn't know; all reported in one render are
// fetched in one request (microtask). An id is asked for once per page load: found, not found or failed alike,
// so an unknown id doesn't refetch on every render. `missing` holds the ids whose request settled without a user, so a
// row can tell "still loading" from "won't come". RequireAuth keys the provider by user, so a switch starts empty.
// No unmount guard: the refs survive StrictMode's double effect, and a guard would drop the in-flight answer.
function useUserDirectory(me: User | null) {
  const [byId, setById] = useState<Record<UserId, User>>({})
  const [missing, setMissing] = useState<ReadonlySet<UserId>>(new Set())
  const asked = useRef(new Set<UserId>())
  const queue = useRef<UserId[]>([])

  const markMissing = useCallback((ids: UserId[]) => {
    if (ids.length > 0) setMissing((known) => new Set([...known, ...ids]))
  }, [])

  const flush = useCallback(() => {
    const ids = queue.current
    queue.current = []
    foodly
      .getUsers(ids)
      .then((users) => {
        setById((known) => ({ ...known, ...indexBy(users, (u) => u.id) }))
        const found = new Set(users.map((u) => u.id))
        markMissing(ids.filter((id) => !found.has(id)))
      })
      .catch(() => markMissing(ids)) // the ids count as not found until the next page load
  }, [markMissing])

  const meId = me?.id
  const request = useCallback(
    (id: UserId) => {
      if (id === meId || asked.current.has(id)) return
      asked.current.add(id)
      queue.current.push(id)
      if (queue.current.length === 1) queueMicrotask(flush)
    },
    [meId, flush],
  )

  const withMe = useMemo(() => (me ? { ...byId, [me.id]: me } : byId), [byId, me])
  return { byId: withMe, missing, request }
}

// The loaded tags plus a background refresh (after a save that created a tag) and the tags created on this device.
// A refresh answer counts only for the load it was started from (a retry starts over) and only if no newer refresh
// answered first. A local tag stays until the server lists it under any spelling.
function useTagCatalog() {
  const req = useRequest(() => foodly.listTags(), [])
  const [refreshed, setRefreshed] = useState<{ base: Tag[]; list: Tag[] } | null>(null)
  const [local, setLocal] = useState<Tag[]>([])
  const seq = useRef(0)
  const base = req.data
  const server = refreshed && refreshed.base === base ? refreshed.list : base

  const refresh = useCallback(() => {
    if (!base) return
    const mine = ++seq.current
    foodly
      .listTags()
      .then((list) => {
        if (mine === seq.current) setRefreshed({ base, list })
      })
      .catch(() => {})
  }, [base])

  const list = useMemo(() => {
    const known = server ?? []
    const pending = local.filter((tag) => !findTag(known, tag.id))
    return pending.length > 0 ? [...known, ...pending] : known
  }, [server, local])
  const byId = useMemo(() => indexBy(list, (t) => t.id), [list])

  const listRef = useRef(list)
  listRef.current = list
  const add = useCallback((added: TagId | Tag): Tag => {
    const existing = findTag(listRef.current, typeof added === 'string' ? added : added.id)
    if (existing) return existing
    const tag: Tag = typeof added === 'string' ? { id: added, svg: null } : added
    listRef.current = [...listRef.current, tag]
    setLocal((tags) => [...tags, tag])
    return tag
  }, [])
  const forget = useCallback((name: TagId) => {
    listRef.current = listRef.current.filter((t) => t.id !== name)
    setLocal((tags) => tags.filter((t) => t.id !== name))
  }, [])
  // After an offline sync the server may know the device's tags under its own spelling (#700): take it, so no local
  // duplicate stays. Back online likewise, for a tag another device created meanwhile.
  useEffect(() => {
    window.addEventListener('online', refresh)
    const stopSynced = foodly.offline.onSynced(refresh)
    return () => {
      window.removeEventListener('online', refresh)
      stopSynced()
    }
  }, [refresh])

  const hasLocal = useCallback(
    (ids: readonly TagId[]) => ids.some((id) => findTag(local, id) && !findTag(server ?? [], id)),
    [local, server],
  )
  return { req, list, byId, add, forget, refresh, hasLocal }
}

export function CatalogProvider({ children }: { children: ReactNode }) {
  const tagCatalog = useTagCatalog()
  const tagsReq = tagCatalog.req
  const meReq = useRequest(() => foodly.me(), [])
  // Profile edits (#576) replace the loaded `me` until it is loaded again. Through `users` it reaches useUser too.
  const [edited, setEdited] = useState<{ base: User; me: User } | null>(null)
  const me = edited && edited.base === meReq.data ? edited.me : meReq.data
  const loadedMe = meReq.data
  const setMe = useCallback(
    (change: (me: User) => User) =>
      setEdited((prev) => {
        if (!loadedMe) return prev
        const current = prev && prev.base === loadedMe ? prev.me : loadedMe
        return { base: loadedMe, me: change(current) }
      }),
    [loadedMe],
  )
  const users = useUserDirectory(me)
  const ingredientsReq = useRequest(() => foodly.listIngredients(), [])
  // Not part of the settled gate below: the sidebar and the list show their own loading state.
  const categories = useCategoriesState()

  // A retry of tags or ingredients reloads only that catalog and must not unmount the pages (an editor with
  // unsaved changes): the full-screen loader is for the first load only. Set in the retry itself, which only
  // exists once the first load has settled.
  const [pastFirstLoad, setPastFirstLoad] = useState(false)
  const { reload: reloadTags } = tagsReq
  const { reload: reloadIngredients } = ingredientsReq
  const retryTags = useCallback(() => {
    setPastFirstLoad(true)
    reloadTags()
  }, [reloadTags])
  const retryIngredients = useCallback(() => {
    setPastFirstLoad(true)
    reloadIngredients()
  }, [reloadIngredients])

  // Graceful degrade: render children once every load has *settled* (ready or
  // error). A failed catalog just yields an empty map + 'error' status; the UI
  // degrades (tokens show as names) rather than crashing. Users aren't waited for: names fill in as they arrive.
  // Reloading `me` (its retry below) shows the loader again: nothing works without the current user.
  const settled = [tagsReq, meReq, ingredientsReq].every((r) => r.status !== 'loading')
  if (meReq.status === 'loading' || (!pastFirstLoad && !settled)) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader />
      </div>
    )
  }

  // Without the current user nothing below works (the list hides every recipe, the editor says "Kein
  // Zugriff", per-user settings would be stored under no user), so the app waits for a retry instead.
  if (meReq.status === 'error') {
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="sr-only">Foodly</h1>
        <ErrorState
          title="Profil konnte nicht geladen werden"
          description={userErrorText(meReq.error)}
          onRetry={meReq.reload}
        />
      </main>
    )
  }

  const value: Catalog = {
    tags: {
      byId: tagCatalog.byId,
      list: tagCatalog.list,
      status: tagsReq.status,
      retry: retryTags,
      add: tagCatalog.add,
      forget: tagCatalog.forget,
      refresh: tagCatalog.refresh,
      hasLocal: tagCatalog.hasLocal,
    },
    users,
    me,
    setMe,
    ingredients: {
      byId: indexBy(ingredientsReq.data, (i) => i.id),
      status: ingredientsReq.status,
      retry: retryIngredients,
    },
    categories: { list: categories.list, status: categories.status, error: categories.error, retry: categories.retry },
    refreshCategories: categories.refresh,
    categoryWriter: categories.writer,
  }

  return (
    <CatalogContext.Provider value={value}>
      <ListedRecipesContext.Provider value={categories.noteListed}>{children}</ListedRecipesContext.Provider>
    </CatalogContext.Provider>
  )
}

const noop = () => {}

// For pages without a session (public view, #516): nothing is loaded, only the given tags are known.
export function StaticCatalogProvider({ tags, children }: { tags: Tag[]; children: ReactNode }) {
  const value = useMemo(
    (): Catalog => ({
      tags: {
        byId: indexBy(tags, (t) => t.id),
        list: tags,
        status: 'ready',
        retry: noop,
        add: (tag) => (typeof tag === 'string' ? { id: tag, svg: null } : tag),
        forget: noop,
        refresh: noop,
        hasLocal: () => false,
      },
      users: { byId: {}, missing: new Set(), request: noop },
      me: null,
      setMe: noop,
      ingredients: { byId: {}, status: 'ready', retry: noop },
      categories: { list: [], status: 'ready', error: null, retry: noop },
      refreshCategories: noop,
      categoryWriter: { patch: () => false, reorder: () => Promise.resolve(), refresh: noop },
    }),
    [tags],
  )
  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>
}

function useCatalog(): Catalog {
  const ctx = useContext(CatalogContext)
  if (!ctx) throw new Error('useCatalog must be used within <CatalogProvider>')
  return ctx
}

export function useTags() {
  return useCatalog().tags
}
export function useTag(id: TagId): Tag | undefined {
  return useCatalog().tags.byId[id]
}
// `unknown`: the lookup settled without a user (not found or failed), so it won't arrive before the next page load.
export function useUserLookup(id: UserId): { user: User | undefined; unknown: boolean } {
  const { byId, missing, request } = useCatalog().users
  useEffect(() => {
    request(id)
  }, [id, request])
  const user = byId[id]
  return { user, unknown: !user && missing.has(id) }
}
export function useUser(id: UserId): User | undefined {
  return useUserLookup(id).user
}
// The known users among `ids`, in order; unknown ones are requested and left out until they load.
export function useUsers(ids: readonly UserId[]): User[] {
  const { byId, request } = useCatalog().users
  const key = ids.join(',')
  useEffect(() => {
    if (key) for (const id of key.split(',')) request(Number(id))
  }, [key, request])
  return ids.flatMap((id) => (byId[id] ? [byId[id]] : []))
}
// Like useUsers, plus `settled`: every lookup has answered (found, not found or failed), so a caller can show
// skeletons until then without waiting forever on an unknown id.
export function useUsersSettled(ids: readonly UserId[]): { users: User[]; settled: boolean } {
  const { byId, missing } = useCatalog().users
  const users = useUsers(ids)
  return { users, settled: ids.every((id) => byId[id] || missing.has(id)) }
}
export function useCurrentUserId(): UserId | null {
  return useCatalog().me?.id ?? null
}
export function useMe(): User | null {
  return useCatalog().me
}
// After a profile edit went through: shows the change everywhere without reloading `me`.
export function useSetMe(): (change: (me: User) => User) => void {
  return useCatalog().setMe
}
export function useCategories() {
  return useCatalog().categories
}
export function useRefreshCategories(): () => void {
  return useCatalog().refreshCategories
}
// Internal to src/catalog: components write through useCategoryActions.
export function useCategoryWriter(): CategoryWriter {
  return useCatalog().categoryWriter
}
export function useIngredients() {
  return useCatalog().ingredients
}
export function useIngredient(id: IngredientId): Ingredient | undefined {
  return useCatalog().ingredients.byId[id]
}
