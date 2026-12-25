// „Delta == Voll“ (#625): random sequences of server changes, offline writes, syncs and interruptions. Every clean sync
// runs twice from the same state, once as delta and once loading everything; store and server must end up equal, and
// every copy must be what the server hands out. A failure names its seed: put it into SEEDS alone to replay it.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { recipeInput, SyncServer } from '../../test/syncServer'
import type { CreateRecipe } from '../protocol'
import { cacheRecipe, enforceOfflineLimits, readCachedRecipe, removeCachedRecipe, type CachedRecipe } from './cache'
import { clearOfflineStore, OFFLINE_STORES, offlineEntries, offlinePut, type OfflineStoreName } from './db'
import { queueRating, queueRecipeWrite } from './localWrites'
import {
  enqueue,
  ensureQueueLoaded,
  flushQueue,
  hasPendingOps,
  isTempId,
  nextTempId,
  pendingRecipeIds,
  resetQueueState,
} from './queue'
import { DEFAULT_OFFLINE_SETTINGS, saveOfflineSettings } from './settings'
import { syncOffline } from './sync'

const ME = 1
const OTHERS = [2, 3]
const GROUPS = [70, 71]
const SEQUENCES = 200
const STEPS = 20
const BLOCKS = 10
const SEEDS = Array.from({ length: SEQUENCES }, (_, i) => 62500 + i)
const HOUR = 60 * 60 * 1000

// mulberry32: small, and the same sequence on every machine.
function random(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    below: (n: number) => Math.floor(next() * n),
    pick: <T>(list: readonly T[]): T | undefined => list[Math.floor(next() * list.length)],
    chance: (p: number) => next() < p,
  }
}
type Random = ReturnType<typeof random>

let now = 0
beforeEach(() => {
  localStorage.clear()
  Object.defineProperty(navigator, 'connection', { get: () => ({ type: 'wifi' }), configurable: true })
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => vi.restoreAllMocks())

type Store = Record<OfflineStoreName, { key: string; value: unknown }[]>

async function dumpStore(): Promise<Store> {
  const stores = await Promise.all(OFFLINE_STORES.map((name) => offlineEntries(name)))
  return Object.fromEntries(OFFLINE_STORES.map((name, i) => [name, stores[i]])) as Store
}

async function restoreStore(store: Store): Promise<void> {
  await clearOfflineStore()
  for (const name of OFFLINE_STORES) for (const { key, value } of store[name]) await offlinePut(name, key, value)
  // Like a restart of the app: the queue is read back from the store.
  resetQueueState()
  await ensureQueueLoaded(ME)
}

// Everything but the note when the last full sync was: the two paths differ there by design.
const comparable = (store: Store) => ({ ...store, meta: store.meta.filter((e) => !e.key.endsWith(':fullSync')) })

const cachedEntries = async () => (await offlineEntries<CachedRecipe>('recipes')).map((e) => e.value)

function changeServer(server: SyncServer, r: Random, label: string): string {
  const id = r.pick([...server.recipes.keys()])
  const kind = r.below(12)
  const user = r.pick([ME, ...OTHERS])!
  if (kind === 0 || id === undefined) return `create ${server.create(user, recipeInput(label))} by ${user}`
  const role = r.pick(['editor', 'viewer', null] as const)!
  const group = r.pick(GROUPS)!
  switch (kind) {
    case 1:
      server.remove(id)
      return `delete ${id}`
    case 2:
      server.edit(id, { tags: [label] })
      return `tags ${id}`
    case 3:
      server.edit(id, { mainImage: r.chance(0.3) ? null : r.below(50) + 1 })
      return `image ${id}`
    case 4:
    case 5:
      server.rate(id, r.pick(OTHERS)!, r.chance(0.3) ? null : r.below(5) + 1)
      return `rating ${id}`
    case 6:
    case 7:
      server.share(id, user, role)
      return `share ${id} with ${user} as ${role}`
    case 8:
      server.shareWithGroup(id, group, role)
      return `group share ${id} with ${group} as ${role}`
    case 9: {
      const member = r.chance(0.6)
      server.setMember(group, ME, member)
      return `member of ${group}: ${member}`
    }
    case 10:
      server.transfer(id, user)
      return `transfer ${id} to ${user}`
    default:
      server.edit(id, { name: label })
      return `edit ${id}`
  }
}

// The user's own actions without network, as `foodly.*` performs them.
async function writeOffline(r: Random, label: string): Promise<string> {
  const id = r.pick((await cachedEntries()).map((e) => e.recipe.id).sort((a, b) => a - b))
  const kind = r.below(5)
  if (id === undefined || kind === 0) {
    const tempId = await nextTempId(ME)
    const input = recipeInput(label)
    await queueRecipeWrite(ME, tempId, input, { kind: 'create', tempId, input })
    return `offline create ${tempId}`
  }
  if (kind === 1) {
    await enqueue(ME, { kind: 'delete', id })
    await removeCachedRecipe(ME, id)
    return `offline delete ${id}`
  }
  if (kind === 2) {
    await queueRating(ME, id, r.chance(0.3) ? null : r.below(5) + 1)
    return `offline rating ${id}`
  }
  const input: CreateRecipe = recipeInput(label, { tags: r.chance(0.5) ? ['offline'] : [] })
  const base = (await readCachedRecipe(ME, id))?.updatedAt ?? undefined
  await queueRecipeWrite(ME, id, input, { kind: 'update', id, input, base })
  return `offline edit ${id}`
}

async function open(server: SyncServer, r: Random): Promise<string> {
  const id = r.pick(server.visible(ME).map((recipe) => recipe.id))
  if (id === undefined || hasPendingOps([id])) return 'open nothing'
  const pinned = r.chance(0.2) ? true : undefined
  await cacheRecipe(ME, server.view(id, ME), { opened: true, pinned })
  await enforceOfflineLimits(1e9)
  return `open ${id}${pinned ? ' and pin' : ''}`
}

const loadedRecipes = (server: SyncServer) => server.count('GET recipe')

async function runSequence(seed: number, stats: { compared: number; delta: number; full: number }): Promise<void> {
  const r = random(seed)
  const server = new SyncServer()
  const log: string[] = []
  now = Date.parse('2026-12-01T00:00:00Z')
  await clearOfflineStore()
  resetQueueState()
  saveOfflineSettings({
    ...DEFAULT_OFFLINE_SETTINGS,
    enabled: true,
    images: 'off',
    maxRecipes: r.pick([10, 25, null])!,
  })
  for (let i = 0; i < 6; i++) changeServer(server, r, `Start ${i}`)
  for (let i = 0; i < 4; i++) server.create(r.pick([ME, ME, 2])!, recipeInput(`Rezept ${i}`))

  const deps = (mayUpload: boolean) => ({
    ...server.syncDeps(ME, { pageSize: 4 }),
    appVersion: 'build-1',
    ...(mayUpload && { upload: () => flushQueue(ME, server.uploadDeps(ME)) }),
  })

  // `server` may also change while the sync runs, or the connection drop: no comparison then (the two paths send
  // different requests), but the next clean sync must make up for it.
  const disturbedSync = async () => {
    if (r.chance(0.6)) server.dropAfter = r.below(8)
    else
      server.onAnswer = () => {
        if (r.chance(0.3)) log.push(`  meanwhile ${changeServer(server, r, `Dazwischen ${log.length}`)}`)
      }
    await syncOffline(ME, deps(r.chance(0.8)))
    server.dropAfter = null
    server.onAnswer = null
    return 'disturbed sync'
  }

  const cleanSync = async () => {
    const mayUpload = r.chance(0.8)
    const start = { store: await dumpStore(), server: server.save() }

    // Both paths start from a restart, which numbers the waiting changes anew.
    await restoreStore(start.store)
    server.resetCount()
    await syncOffline(ME, { ...deps(mayUpload), getSyncState: undefined })
    const full = { store: await dumpStore(), server: server.save(), loads: loadedRecipes(server) }

    await restoreStore(start.store)
    server.load(start.server)
    server.resetCount()
    await syncOffline(ME, deps(mayUpload))
    const delta = { store: await dumpStore(), server: server.save(), loads: loadedRecipes(server) }

    expect(comparable(delta.store)).toEqual(comparable(full.store))
    expect(delta.server).toEqual(full.server)
    expect(delta.loads).toBeLessThanOrEqual(full.loads)
    const pending = pendingRecipeIds()
    for (const { recipe } of await cachedEntries())
      if (!pending.has(recipe.id)) {
        expect(isTempId(recipe.id)).toBe(false)
        expect(recipe).toEqual(server.view(recipe.id, ME))
      }
    stats.compared++
    stats.delta += delta.loads
    stats.full += full.loads
    return `sync (upload: ${mayUpload})`
  }

  try {
    for (let step = 0; step < STEPS; step++) {
      now += r.chance(0.1) ? 20 * HOUR : HOUR / 10
      const kind = r.below(100)
      const label = `Schritt ${step}`
      if (kind < 35) log.push(changeServer(server, r, label))
      else if (kind < 55) log.push(await writeOffline(r, label))
      else if (kind < 65) log.push(await open(server, r))
      else if (kind < 75) log.push(await disturbedSync())
      else log.push(await cleanSync())
    }
    log.push(await cleanSync())
  } catch (error) {
    throw Object.assign(new Error(`seed ${seed} failed after:\n${log.join('\n')}`), { cause: error })
  }
}

const block = Math.ceil(SEEDS.length / BLOCKS)
it.each(Array.from({ length: Math.ceil(SEEDS.length / block) }, (_, i) => SEEDS.slice(i * block, (i + 1) * block)))(
  'delta equals full, seeds from %i',
  async (...seeds: number[]) => {
    const stats = { compared: 0, delta: 0, full: 0 }
    for (const seed of seeds) await runSequence(seed, stats)
    // The comparison is worth something only if both paths really differ in what they load.
    expect(stats.compared).toBeGreaterThanOrEqual(seeds.length)
    if (seeds.length > 1) expect(stats.delta).toBeLessThan(stats.full)
  },
  60_000,
)
