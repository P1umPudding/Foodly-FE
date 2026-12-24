// The delta sync (#625): only recipes the server reports as changed are loaded. Random sequences: sync.random.test.ts.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recipeInput, SyncServer } from '../../test/syncServer'
import { ApiError, NetworkError } from '../http'
import type { CreateRecipe, Recipe, RecipeId } from '../protocol'
import {
  cacheRecipe,
  clearOfflineCache,
  isRecipePinned,
  listCachedRecipes,
  readCachedRecipe,
  type CachedRecipe,
} from './cache'
import { clearOfflineStore, offlineGet } from './db'
import { queueRating, queueRecipeWrite } from './localWrites'
import { flushQueue, queueConflicts, queueState, resetQueueState } from './queue'
import { DEFAULT_OFFLINE_SETTINGS, saveOfflineSettings, type OfflineSettings } from './settings'
import { readSyncedAt, syncOffline, type SyncDeps } from './sync'

const ME = 1
const OTHER = 2
const GROUP = 70
const DAY = 24 * 60 * 60 * 1000

let server: SyncServer
let now: number

const settings = (change: Partial<OfflineSettings> = {}) =>
  saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true, images: 'off', ...change })

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  resetQueueState()
  Object.defineProperty(navigator, 'connection', { get: () => ({ type: 'wifi' }), configurable: true })
  settings()
  server = new SyncServer()
  now = Date.parse('2026-12-01T08:00:00Z')
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => vi.restoreAllMocks())

const sync = (deps: Partial<SyncDeps> = {}) =>
  syncOffline(ME, {
    ...server.syncDeps(ME),
    upload: () => flushQueue(ME, server.uploadDeps(ME)),
    appVersion: 'build-1',
    ...deps,
  })
// The first sync is a full one and fills the cache; the counters start after it.
async function synced() {
  await sync()
  server.resetCount()
}
const loads = () => server.requests.filter((r) => r.startsWith('GET recipe')).map((r) => Number(r.split(' ')[2]))
const cachedIds = async () => (await listCachedRecipes(ME)).map((r) => r.id).sort((a, b) => a - b)
const entry = (id: RecipeId) => offlineGet<CachedRecipe>('recipes', `${ME}:${id}`)

async function editOffline(id: RecipeId, change: Partial<CreateRecipe> & { name: string }) {
  const base = (await readCachedRecipe(ME, id))?.updatedAt ?? undefined
  const input = recipeInput(change.name, change)
  return queueRecipeWrite(ME, id, input, { kind: 'update', id, input, base })
}

describe('what is loaded', () => {
  it('asks once for the versions and loads nothing when nothing changed', async () => {
    for (let i = 0; i < 5; i++) server.create(ME, recipeInput(`R${i}`))
    await synced()
    expect(await sync()).toBe('done')
    expect(server.count('GET sync-state')).toBe(1)
    expect(loads()).toEqual([])
  })

  // `setup` runs before the first sync, `change` after it.
  type Case = {
    name: string
    owner?: number
    setup?: (id: RecipeId) => void
    change: (id: RecipeId) => void
    expected: Partial<Recipe>
    sameVersion?: boolean
  }
  const cases: Case[] = [
    { name: 'content', change: (id) => server.edit(id, { name: 'Neu' }), expected: { name: 'Neu' } },
    { name: 'tags', change: (id) => server.edit(id, { tags: ['Vegan'] }), expected: { tags: ['Vegan'] } },
    {
      name: 'an image',
      change: (id) => server.edit(id, { mainImage: 9 }),
      expected: { mainImage: { id: 9, hash: 'hash-9', name: null } },
    },
    {
      name: "someone else's rating",
      setup: (id) => server.share(id, OTHER, 'viewer'),
      change: (id) => server.rate(id, OTHER, 4),
      expected: { rating: [{ user: OTHER, rating: 4 }] },
    },
    {
      name: "someone else's rating removed",
      setup: (id) => server.rate(id, OTHER, 4),
      change: (id) => server.rate(id, OTHER, null),
      expected: { rating: [] },
    },
    { name: 'an editor', change: (id) => server.share(id, OTHER, 'editor'), expected: { editors: [OTHER] } },
    { name: 'a viewer', change: (id) => server.share(id, OTHER, 'viewer'), expected: { viewers: [OTHER] } },
    {
      name: 'a group share',
      change: (id) => server.shareWithGroup(id, GROUP, 'viewer'),
      expected: { viewerGroups: [GROUP] } as Partial<Recipe>,
    },
    {
      name: 'a new owner',
      setup: (id) => server.share(id, OTHER, 'editor'),
      change: (id) => server.transfer(id, OTHER),
      expected: { owner: OTHER, editors: [ME], myRole: 'editor' },
    },
    {
      name: 'a role through a group, without a new version',
      owner: OTHER,
      setup: (id) => {
        server.share(id, ME, 'viewer')
        server.shareWithGroup(id, GROUP, 'editor')
      },
      change: () => server.setMember(GROUP, ME, true),
      expected: { myRole: 'editor' },
      sameVersion: true,
    },
    {
      name: 'only the access date, without a new version',
      owner: OTHER,
      setup: (id) => {
        server.setMember(GROUP, ME, true)
        server.shareWithGroup(id, GROUP, 'viewer')
      },
      change: () => {
        server.setMember(GROUP, ME, false)
        server.setMember(GROUP, ME, true)
      },
      expected: { myRole: 'viewer' },
      sameVersion: true,
    },
  ]
  it.each(cases)('loads the recipe after a change of $name, and only that one', async (c) => {
    const id = server.create(c.owner ?? ME, recipeInput('Alt'))
    server.create(ME, recipeInput('Unbeteiligt'))
    c.setup?.(id)
    await synced()
    const before = await readCachedRecipe(ME, id)

    c.change(id)
    await sync()
    expect(loads()).toEqual([id])
    const after = await readCachedRecipe(ME, id)
    expect(after).toMatchObject(c.expected)
    expect(after).toEqual(server.view(id, ME))
    expect(after?.syncVersion === before?.syncVersion).toBe(c.sameVersion ?? false)

    server.resetCount()
    await sync()
    expect(loads()).toEqual([])
  })

  it('compares for equality, so a version that went back (a restored server) is loaded too', async () => {
    const id = server.create(ME, recipeInput('Alt'))
    server.edit(id, { name: 'Vor dem Backup' })
    await synced()
    Object.assign(server.recipes.get(id)!, { name: 'Aus dem Backup', syncVersion: 1 })
    await sync()
    expect((await readCachedRecipe(ME, id))?.name).toBe('Aus dem Backup')
  })

  it('loads a recipe whose role alone differs', async () => {
    const id = server.create(ME, recipeInput('A'))
    await synced()
    const deps = server.syncDeps(ME)
    await sync({
      getSyncState: async () => (await deps.getSyncState()).map((s) => ({ ...s, myRole: 'viewer' as const })),
    })
    expect(loads()).toEqual([id])
  })

  it('loads a copy from before the versions existed', async () => {
    const id = server.create(ME, recipeInput('Alt'))
    await synced()
    const { syncVersion: _, myRole: __, ...old } = (await readCachedRecipe(ME, id))!
    await cacheRecipe(ME, old)
    await sync()
    expect(loads()).toEqual([id])
  })

  it('loads everything when the versions fail with an HTTP error, and leaves the copies alone without network', async () => {
    const ids = [server.create(ME, recipeInput('A')), server.create(ME, recipeInput('B'))]
    await synced()
    const at = await readSyncedAt(ME)
    server.edit(ids[0], { name: 'A2' })
    now += 1000
    await sync({ getSyncState: () => Promise.reject(new NetworkError('offline')) })
    expect(loads()).toEqual([])
    // „Zuletzt synchronisiert“ must not claim a comparison that never happened.
    expect(await readSyncedAt(ME)).toBe(at)

    await sync({ getSyncState: () => Promise.reject(new ApiError('kaputt', 500)) })
    expect(loads()).toEqual(ids)
    expect((await readCachedRecipe(ME, ids[0]))?.name).toBe('A2')
  })
})

describe('two clients and offline edits', () => {
  it('two devices editing in turns end up with the same recipe', async () => {
    const id = server.create(ME, recipeInput('Start'))
    await synced()
    for (let i = 0; i < 4; i++) {
      await editOffline(id, { name: `Gerät A ${i}` })
      await sync()
      expect(server.view(id, ME).name).toBe(`Gerät A ${i}`)
      server.edit(id, { name: `Gerät B ${i}` })
      await sync()
      expect(await readCachedRecipe(ME, id)).toEqual(server.view(id, ME))
    }
    expect(queueConflicts()).toEqual([])
  })

  it('an offline edit of a recipe changed elsewhere becomes one conflict and the server version stays (#557)', async () => {
    const id = server.create(ME, recipeInput('Start'))
    await synced()
    await editOffline(id, { name: 'Offline' })
    server.edit(id, { name: 'Server' })
    await sync()
    expect(queueConflicts()).toHaveLength(1)
    expect(queueConflicts()[0]).toMatchObject({ recipeId: id, status: 409 })
    expect(queueState().pending).toBe(0)
    expect(await readCachedRecipe(ME, id)).toEqual(server.view(id, ME))
    expect(server.view(id, ME).name).toBe('Server')

    await sync()
    expect(queueConflicts()).toHaveLength(1)
  })

  it('a rating elsewhere is no conflict, and both the edit and the rating arrive', async () => {
    const id = server.create(ME, recipeInput('Start'))
    await synced()
    await editOffline(id, { name: 'Offline' })
    server.rate(id, OTHER, 5)
    await sync()
    expect(queueConflicts()).toEqual([])
    expect(await readCachedRecipe(ME, id)).toMatchObject({ name: 'Offline', rating: [{ user: OTHER, rating: 5 }] })
  })

  it('a rating made offline is loaded back after its upload', async () => {
    const id = server.create(ME, recipeInput('Start'))
    await synced()
    await queueRating(ME, id, 3)
    expect((await readCachedRecipe(ME, id))?.syncVersion).toBeUndefined()
    await sync()
    expect(await readCachedRecipe(ME, id)).toEqual(server.view(id, ME))
  })

  it('neither replaces nor removes a recipe whose changes still wait', async () => {
    const [edited, gone] = [server.create(ME, recipeInput('A')), server.create(ME, recipeInput('B'))]
    await synced()
    await editOffline(edited, { name: 'A offline' })
    await editOffline(gone, { name: 'B offline' })
    server.rate(edited, OTHER, 2)
    server.remove(gone)
    await sync({ upload: undefined })
    expect(loads()).toEqual([])
    // The version stands for the server's content only, so the edited copy has none.
    const copy = await readCachedRecipe(ME, edited)
    expect(copy).toMatchObject({ name: 'A offline', myRole: 'owner' })
    expect(copy?.syncVersion).toBeUndefined()
    expect((await readCachedRecipe(ME, gone))?.name).toBe('B offline')

    await sync()
    expect(await cachedIds()).toEqual([edited])
    expect(await readCachedRecipe(ME, edited)).toEqual(server.view(edited, ME))
    expect(queueConflicts()).toHaveLength(1)
  })

  it('an edit made while the answer is on its way is not overwritten', async () => {
    const id = server.create(ME, recipeInput('Start'))
    await synced()
    server.rate(id, OTHER, 4)
    const deps = server.syncDeps(ME)
    await sync({
      getRecipe: async (rid) => {
        const answer = await deps.getRecipe(rid)
        await editOffline(id, { name: 'Dazwischen' })
        return answer
      },
    })
    expect((await readCachedRecipe(ME, id))?.name).toBe('Dazwischen')
    await sync()
    expect(await readCachedRecipe(ME, id)).toEqual(server.view(id, ME))
    expect(server.view(id, ME).name).toBe('Dazwischen')
  })

  it('a newer copy stored while the answer is on its way is not replaced by the older one', async () => {
    const id = server.create(ME, recipeInput('Start'))
    await synced()
    server.edit(id, { name: 'Zwei' })
    const deps = server.syncDeps(ME)
    await sync({
      getRecipe: async (rid) => {
        const answer = await deps.getRecipe(rid)
        server.edit(id, { name: 'Drei' })
        await cacheRecipe(ME, server.view(id, ME), { opened: true })
        return answer
      },
    })
    expect((await readCachedRecipe(ME, id))?.name).toBe('Drei')
  })

  it('a change right after the versions were read is found by the next sync', async () => {
    const id = server.create(ME, recipeInput('Start'))
    await synced()
    server.onAnswer = (request) => {
      if (request === 'GET sync-state') server.edit(id, { name: 'Danach' })
    }
    await sync()
    server.onAnswer = null
    await sync()
    expect(await readCachedRecipe(ME, id)).toEqual(server.view(id, ME))
  })
})

describe('recipes that are gone', () => {
  it('drops deleted and withdrawn recipes, pinned or not, without asking for them', async () => {
    const deleted = server.create(ME, recipeInput('Gelöscht'))
    const withdrawn = server.create(OTHER, recipeInput('Entzogen'))
    const viaGroup = server.create(OTHER, recipeInput('Gruppe'))
    const kept = server.create(ME, recipeInput('Bleibt'))
    server.share(withdrawn, ME, 'viewer')
    server.shareWithGroup(viaGroup, GROUP, 'viewer')
    server.setMember(GROUP, ME, true)
    await synced()
    await cacheRecipe(ME, server.view(deleted, ME), { pinned: true })

    server.remove(deleted)
    server.share(withdrawn, ME, null)
    server.setMember(GROUP, ME, false)
    await sync()
    expect(await cachedIds()).toEqual([kept])
    expect(loads()).toEqual([])
  })

  it('keeps a recipe that was cached only after the versions were asked for', async () => {
    server.create(ME, recipeInput('Alt'))
    await synced()
    const deps = server.syncDeps(ME)
    let created = 0
    await sync({
      searchRecipes: undefined,
      getSyncState: async () => {
        const states = await deps.getSyncState()
        created = server.create(ME, recipeInput('Gerade angelegt'))
        await cacheRecipe(ME, server.view(created, ME), { opened: true })
        return states
      },
    })
    expect(await cachedIds()).toContain(created)
  })
})

describe('interruption', () => {
  it('keeps what was loaded, writes no half entry, and the next sync loads only the rest', async () => {
    const ids = Array.from({ length: 6 }, (_, i) => server.create(ME, recipeInput(`R${i}`)))
    await synced()
    ids.forEach((id) => server.edit(id, { name: `Neu ${id}` }))
    // The versions and three recipes get through.
    server.dropAfter = 4
    await sync()
    const loadedFirst = loads()
    expect(loadedFirst).toHaveLength(3)
    for (const id of ids) {
      const copy = await readCachedRecipe(ME, id)
      if (loadedFirst.includes(id)) expect(copy).toEqual(server.view(id, ME))
      else expect(copy).toMatchObject({ name: `R${ids.indexOf(id)}`, syncVersion: 1 })
    }

    server.dropAfter = null
    server.resetCount()
    await sync()
    expect(loads().sort((a, b) => a - b)).toEqual(ids.filter((id) => !loadedFirst.includes(id)))
    for (const id of ids) expect(await readCachedRecipe(ME, id)).toEqual(server.view(id, ME))
  })
})

describe('the full sync', () => {
  let ids: RecipeId[]
  beforeEach(async () => {
    ids = [server.create(ME, recipeInput('A')), server.create(ME, recipeInput('B'))]
    await synced()
  })

  it('runs once a day and heals a copy whose version wrongly says it is current', async () => {
    await cacheRecipe(ME, { ...server.view(ids[0], ME), name: 'Kaputt' })
    now += DAY - 1
    await sync()
    expect(loads()).toEqual([])
    now += 1
    await sync()
    expect(server.count('GET sync-state')).toBe(1)
    expect(loads()).toEqual(ids)
    expect((await readCachedRecipe(ME, ids[0]))?.name).toBe('A')

    server.resetCount()
    await sync()
    expect(loads()).toEqual([])
  })

  it('runs after an app update and after the clock was set back', async () => {
    await sync({ appVersion: 'build-2' })
    expect(loads()).toEqual(ids)
    server.resetCount()
    await sync({ appVersion: 'build-2' })
    expect(loads()).toEqual([])
    now -= DAY
    await sync({ appVersion: 'build-2' })
    expect(loads()).toEqual(ids)
  })

  it('is made up for by the next sync where it broke off, and does not claim to have synced', async () => {
    await cacheRecipe(ME, { ...server.view(ids[1], ME), name: 'Kaputt' })
    const at = await readSyncedAt(ME)
    now += DAY
    server.dropAfter = 1
    await sync()
    expect(loads()).toEqual([ids[0]])
    expect(await readSyncedAt(ME)).toBe(at)
    server.dropAfter = null
    server.resetCount()
    await sync()
    expect(loads()).toEqual([ids[1]])
    expect(await readCachedRecipe(ME, ids[1])).toEqual(server.view(ids[1], ME))
  })

  it('is not repeated for the others when one recipe keeps failing', async () => {
    now += DAY
    const deps = server.syncDeps(ME)
    const getRecipe = vi.fn((id: RecipeId) =>
      id === ids[0] ? Promise.reject(new ApiError('kaputt', 500)) : deps.getRecipe(id),
    )
    await sync({ getRecipe })
    getRecipe.mockClear()
    await sync({ getRecipe })
    expect(getRecipe.mock.calls).toEqual([[ids[0]]])
  })

  it('still drops recipes by 404 and 403 (#392)', async () => {
    now += DAY
    server.remove(ids[0])
    await sync()
    expect(await cachedIds()).toEqual([ids[1]])
  })

  it('is kept per user', async () => {
    const theirs = server.create(OTHER, recipeInput('C'))
    await cacheRecipe(OTHER, { ...server.view(theirs, OTHER), name: 'alt' })
    await syncOffline(OTHER, { ...server.syncDeps(OTHER), appVersion: 'build-1' })
    expect(loads()).toEqual([theirs])
  })
})

describe('fill and limits (#556)', () => {
  it('fills free places and evicts as before while unchanged recipes are not loaded', async () => {
    settings({ maxRecipes: 10 })
    for (let i = 0; i < 12; i++) server.create(ME, recipeInput(`R${i}`))
    await synced()
    const first = await cachedIds()
    expect(first).toHaveLength(10)
    server.remove(first[9])
    await sync()
    const second = await cachedIds()
    expect(second).toHaveLength(10)
    // One place became free, so one recipe is loaded.
    expect(loads()).toEqual(second.filter((id) => !first.includes(id)))
  })

  it('leaves a recipe alone that was opened while the fill was loading it', async () => {
    await synced()
    const id = server.create(ME, recipeInput('A'))
    const deps = server.syncDeps(ME)
    await sync({
      getRecipe: async (rid) => {
        const answer = await deps.getRecipe(rid)
        server.edit(id, { name: 'A2' })
        await cacheRecipe(ME, server.view(id, ME), { opened: true })
        return answer
      },
    })
    expect((await readCachedRecipe(ME, id))?.name).toBe('A2')
  })

  it('keeps pin and place in the opened order', async () => {
    const id = server.create(ME, recipeInput('A'))
    await cacheRecipe(ME, server.view(id, ME), { opened: true, pinned: true })
    const { lastOpened } = (await entry(id))!
    await synced()
    server.edit(id, { name: 'A2' })
    await sync()
    expect(await isRecipePinned(ME, id)).toBe(true)
    expect((await entry(id))?.lastOpened).toBe(lastOpened)
  })
})

describe('images of unchanged recipes', () => {
  it('are still fetched when they are missing, and counted', async () => {
    const id = server.create(ME, recipeInput('A', { mainImage: 5 }))
    await synced()
    const before = (await entry(id))!.bytes
    settings({ images: 'always' })
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array<number>(92).fill(0)])
    const fetchImage = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(png, { headers: { 'content-type': 'image/png' } }))
    await sync()
    expect(loads()).toEqual([])
    expect(fetchImage).toHaveBeenCalledOnce()
    expect((await entry(id))!.bytes).toBe(before + 100)
    await sync()
    expect(fetchImage).toHaveBeenCalledOnce()
  })
})

describe('user switch', () => {
  it('stops the running sync without writing, and the next user gets a pass of their own', async () => {
    const mine = server.create(ME, recipeInput('Meins'))
    server.create(ME, recipeInput('Meins 2'))
    const theirs = server.create(OTHER, recipeInput('Fremd'))
    await synced()
    server.edit(mine, { name: 'Neu' })
    let current = ME
    const deps = server.syncDeps(ME)
    let second: Promise<unknown> | null = null
    const first = sync({
      isCurrent: () => current === ME,
      getRecipe: async (id) => {
        const answer = await deps.getRecipe(id)
        current = OTHER
        await clearOfflineCache(resetQueueState)
        second = syncOffline(OTHER, { ...server.syncDeps(OTHER), appVersion: 'build-1' })
        return answer
      },
    })
    expect(await first).toBe('skipped')
    expect(await second).toBe('done')
    expect(await listCachedRecipes(ME)).toEqual([])
    expect((await listCachedRecipes(OTHER)).map((r) => r.id)).toEqual([theirs])
    expect(await readSyncedAt(ME)).toBeUndefined()
  })

  it('does not start for a user who is no longer signed in', async () => {
    server.create(ME, recipeInput('A'))
    await synced()
    expect(await sync({ isCurrent: () => false })).toBe('skipped')
    expect(server.requests).toEqual([])
  })
})

it('measures requests and bytes for 30 recipes, before and after (#625)', async () => {
  settings({ maxRecipes: 100 })
  const { default: seed } = await import('../../mocks/data/recipes.json')
  for (let i = 0; i < 30; i++) {
    const { name, tags, notes, sections } = seed[i % seed.length] as unknown as Recipe
    const lines = sections.map((section) => ({
      ...section,
      ingredients: section.ingredients.map((line) => ({ ...line, ingredient: line.ingredient?.id ?? null })),
    }))
    server.create(ME, recipeInput(`${name} ${i}`, { tags, notes, sections: lines }))
  }
  await synced()
  const measure = async (deps: Partial<SyncDeps>) => {
    server.resetCount()
    await sync({ searchRecipes: undefined, ...deps })
    return { requests: server.requests.length, bytes: server.bytes }
  }
  const full = { getSyncState: undefined }
  const unchanged = { before: await measure(full), after: await measure({}) }
  const [a, b] = await cachedIds()
  const edit = () => [a, b].forEach((id) => server.edit(id, { source: 'Oma' }))
  edit()
  const changedBefore = await measure(full)
  edit()
  const twoChanges = { before: changedBefore, after: await measure({}) }
  // The PR's numbers: VITE_SYNC_MEASURE=1 npx vitest run src/api/offline/sync.delta.test.ts
  if (import.meta.env.VITE_SYNC_MEASURE) console.log(JSON.stringify({ unchanged, twoChanges }))
  expect(unchanged.before.requests).toBe(30)
  expect(unchanged.after.requests).toBe(1)
  expect(twoChanges.before.requests).toBe(30)
  expect(twoChanges.after.requests).toBe(3)
  expect(unchanged.after.bytes).toBeLessThan(unchanged.before.bytes / 5)
})
