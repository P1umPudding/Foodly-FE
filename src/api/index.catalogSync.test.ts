// Conditional catalog loads in the offline sync (#626), through `foodly.*` against a server that answers ETags like
// backend #624: a hash (here: the body itself) of what this user gets, 304 without a body when it still matches.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { skipMockLatency } from '../test/fastMock'
import { jsonResponse, seedSession } from '../test/auth'
import { clearOfflineStore, offlineDelete, offlineGet, offlinePut } from './offline/db'
import tagData from '../mocks/data/tags.json'
import ingredientData from '../mocks/data/ingredients.json'
import categoryData from '../mocks/data/categories.json'

const ME = 1
const OTHER = 2
const DAY = 24 * 60 * 60 * 1000
type Name = 'me' | 'tags' | 'ingredients' | 'categories'
type Request = { name: string; sent: string | null; status: number; bytes: number }

let data: Record<Name, unknown>
let requests: Request[]
let failing: Name | null
let online: boolean
let now: number
let onRequest: ((name: Name) => Promise<void>) | null
let settle: () => Promise<void>

// Stands for a hash: short, and different for different bodies.
const tagOf = (body: string) => {
  let hash = 0
  for (const char of body) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0
  return `"${hash}-${body.length}"`
}
const list = (items: unknown[], cursor: string | null = null) => ({ data: items, cursor })

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  seedSession({ userId: ME })
  localStorage.setItem('foodly.offline.settings', JSON.stringify({ enabled: true, images: 'off' }))
  data = {
    me: { id: ME, name: 'Ich', profilePicture: null },
    tags: list(tagData),
    ingredients: list(ingredientData),
    categories: list(categoryData),
  }
  requests = []
  failing = null
  online = true
  onRequest = null
  now = Date.parse('2026-12-01T08:00:00Z')
  settle = async () => {}
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname.replace('/api/v1', '')
    if (path === '/recipes/sync-state') return jsonResponse(200, { data: [] })
    if (path === '/recipes/search') return jsonResponse(200, list([]))
    if (init?.method === 'PATCH') {
      data.me = { ...(data.me as object), ...(JSON.parse(String(init.body)) as object) }
      return jsonResponse(200, data.me)
    }
    const name = (path === '/users/me' ? 'me' : path.slice(1)) as Name
    if (init?.method === 'PUT' || init?.method === 'DELETE') return jsonResponse(200, {})
    if (!(name in data)) throw new Error(`unexpected fetch ${path}`)
    if (failing === name) return jsonResponse(500, { error: { message: 'kaputt' } })
    const page = url.searchParams.get('page')
    const body = JSON.stringify(page && page !== '1' ? list([{ id: 900, name: `Seite ${page}` }]) : data[name])
    const etag = tagOf(body)
    const sent = new Headers(init?.headers).get('If-None-Match')
    const unchanged = sent === etag
    requests.push({ name, sent, status: unchanged ? 304 : 200, bytes: unchanged ? 0 : new Blob([body]).size })
    await onRequest?.(name)
    return new Response(unchanged ? null : body, { status: unchanged ? 304 : 200, headers: { ETag: etag } })
  })
})
afterEach(async () => {
  await settle()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function load(mode: '' | '1' = '') {
  vi.stubEnv('VITE_MOCK', mode)
  vi.resetModules()
  const api = await import('./index')
  settle = api.settleOfflineWrites
  await api.bootstrap()
  return api
}
const cached = (name: Name, user = ME) => offlineGet('meta', `${user}:catalog:${name}`)
const storedTag = (name: Name, user = ME) => offlineGet<string>('meta', `${user}:catalogTag:${name}`)
const statuses = () => Object.fromEntries(requests.map((r) => [r.name, r.status]))
const items = (name: Name) => (data[name] as { data: unknown[] }).data
const ALL = (status: number) => ({ me: status, tags: status, ingredients: status, categories: status })

// The first sync is a full one.
async function synced() {
  const api = await load()
  await api.foodly.offline.sync()
  requests = []
  return api
}

it('transfers no unchanged catalog and replaces a changed one with its ETag', async () => {
  const { foodly } = await synced()
  await foodly.offline.sync()
  expect(statuses()).toEqual(ALL(304))
  expect(requests.reduce((n, r) => n + r.bytes, 0)).toBe(0)
  expect(await cached('tags')).toEqual(tagData)

  const before = await storedTag('tags')
  data.tags = list([{ id: 'Neu', svg: null }])
  requests = []
  await foodly.offline.sync()
  expect(statuses()).toEqual({ ...ALL(304), tags: 200 })
  expect(await cached('tags')).toEqual([{ id: 'Neu', svg: null }])
  expect(await storedTag('tags')).not.toBe(before)

  requests = []
  await foodly.offline.sync()
  expect(statuses()).toEqual(ALL(304))
})

it('the reads at app start keep the ETag too, so the sync after them transfers nothing', async () => {
  await synced()
  data.tags = list([{ id: 'Neu', svg: null }])
  // A restart of the app.
  const { foodly } = await load()
  await Promise.all([foodly.me(), foodly.listTags(), foodly.listIngredients(), foodly.listCategories()])
  expect(requests.every((r) => r.sent === null)).toBe(true)
  requests = []
  await foodly.offline.sync()
  expect(statuses()).toEqual(ALL(304))
  expect(await cached('tags')).toEqual([{ id: 'Neu', svg: null }])
})

it('an ETag without its data is dropped and the catalog loaded', async () => {
  const { foodly } = await synced()
  await offlineDelete('meta', `${ME}:catalog:tags`)
  await foodly.offline.sync()
  expect(requests.find((r) => r.name === 'tags')).toMatchObject({ sent: null, status: 200 })
  expect(await cached('tags')).toEqual(tagData)
})

it('data without an ETag (from before #626) is loaded', async () => {
  const { foodly } = await synced()
  await offlineDelete('meta', `${ME}:catalogTag:ingredients`)
  await foodly.offline.sync()
  expect(statuses()).toEqual({ ...ALL(304), ingredients: 200 })
})

it('a catalog changed on the device loses its ETag, so the server state comes back', async () => {
  const { foodly } = await synced()
  await foodly.updateMe({ name: 'Neuer Name' })
  await settle()
  expect(await cached('me')).toMatchObject({ name: 'Neuer Name' })
  expect(await storedTag('me')).toBeUndefined()
  await foodly.offline.sync()
  expect(statuses()).toEqual({ ...ALL(304), me: 200 })
  expect(await cached('me')).toEqual(data.me)
})

it('the full sync sends no If-None-Match and heals a wrong copy', async () => {
  const { foodly } = await synced()
  await offlinePut('meta', `${ME}:catalog:tags`, [{ id: 'Kaputt', svg: null }])
  await foodly.offline.sync()
  expect(await cached('tags')).toEqual([{ id: 'Kaputt', svg: null }])

  now += DAY
  requests = []
  await foodly.offline.sync()
  expect(requests.map((r) => r.sent)).toEqual([null, null, null, null])
  expect(await cached('tags')).toEqual(tagData)
})

it('is due once a day also without a cached recipe and with syncs in between', async () => {
  const { foodly } = await synced()
  await offlinePut('meta', `${ME}:catalog:tags`, [{ id: 'Kaputt', svg: null }])
  for (let i = 0; i < 2; i++) {
    now += DAY / 2
    await foodly.offline.sync()
  }
  expect(await cached('tags')).toEqual(tagData)
})

it('a 304 for a copy cleared meanwhile loads the catalog instead', async () => {
  const { foodly } = await synced()
  onRequest = async (name) => {
    onRequest = null
    expect(name).toBe('me')
    await foodly.offline.clear()
  }
  await foodly.offline.sync()
  expect(requests.filter((r) => r.name === 'me').map((r) => r.status)).toEqual([304, 200])
  expect(await cached('me')).toEqual(data.me)
  expect(await cached('tags')).toEqual(tagData)
})

it('a catalog the full sync could not load is loaded by the next one', async () => {
  const { foodly } = await synced()
  await offlinePut('meta', `${ME}:catalog:tags`, [{ id: 'Kaputt', svg: null }])
  now += DAY
  failing = 'tags'
  await foodly.offline.sync()
  expect(await cached('tags')).toEqual([{ id: 'Kaputt', svg: null }])
  failing = null
  requests = []
  await foodly.offline.sync()
  expect(statuses()).toEqual({ ...ALL(304), tags: 200 })
  expect(await cached('tags')).toEqual(tagData)
})

it('a failed load outside the full sync keeps data and ETag', async () => {
  const { foodly } = await synced()
  const before = await storedTag('tags')
  failing = 'tags'
  await foodly.offline.sync()
  expect(await cached('tags')).toEqual(tagData)
  expect(await storedTag('tags')).toBe(before)
})

it('waiting category changes keep the local lists and skip the request; afterwards they are loaded', async () => {
  const { foodly } = await synced()
  const settings = { enabled: true, images: 'off', upload: 'wifi', download: 'mobile' }
  localStorage.setItem('foodly.offline.settings', JSON.stringify(settings))
  let connection = 'cellular'
  Object.defineProperty(navigator, 'connection', { get: () => ({ type: connection }), configurable: true })
  const [category] = categoryData
  online = false
  for (const id of category.recipes) await foodly.removeFromCategory(category.id, id)
  online = true
  await foodly.offline.sync()
  expect(requests.map((r) => r.name)).toEqual(['me', 'tags', 'ingredients'])
  expect(await cached('categories')).toContainEqual(expect.objectContaining({ id: category.id, recipes: [] }))

  connection = 'wifi'
  requests = []
  await foodly.offline.sync()
  expect(statuses()).toEqual({ ...ALL(304), categories: 200 })
  Object.defineProperty(navigator, 'connection', { get: () => undefined, configurable: true })
})

it('another user never sends or gets the ETags and data of the one before', async () => {
  await synced()
  const mine = await storedTag('tags')
  expect(mine).toBeDefined()
  seedSession({ userId: OTHER })
  const { foodly } = await load()
  await settle()
  expect(await cached('tags', ME)).toBeUndefined()
  // The previous user's entries come back late, and no full sync is due: only the key per user keeps them apart.
  await offlinePut('meta', `${ME}:catalog:tags`, tagData)
  await offlinePut('meta', `${ME}:catalogTag:tags`, mine)
  await offlinePut('meta', `${OTHER}:fullSync`, { at: now, appVersion: __FOODLY_VERSION__ })
  await foodly.offline.sync()
  expect(requests.map((r) => r.sent)).toEqual([null, null, null, null])
  expect(await cached('tags', OTHER)).toEqual(tagData)
})

it('more than one page of categories is always loaded in full: the ETag covers only the first', async () => {
  const { foodly } = await synced()
  data.categories = list(categoryData, '2')
  for (let i = 0; i < 2; i++) {
    requests = []
    await foodly.offline.sync()
    expect(requests.filter((r) => r.name === 'categories').map((r) => r.status)).toEqual([200, 200])
    expect(await cached('categories')).toHaveLength(categoryData.length + 1)
    expect(await storedTag('categories')).toBeUndefined()
  }
  // Back to one page: the ETag counts again.
  data.categories = list(categoryData)
  await foodly.offline.sync()
  requests = []
  await foodly.offline.sync()
  expect(statuses()).toEqual(ALL(304))
})

it('works the same in mock mode', async () => {
  skipMockLatency()
  const { foodly, socket } = await load('1')
  await foodly.offline.sync()
  const answers: unknown[] = []
  const real = socket.request.bind(socket)
  vi.spyOn(socket, 'request').mockImplementation(async (type, payload) => {
    const answer = await real(type, payload)
    if (type === 'catalog.load') answers.push(answer)
    return answer as never
  })
  await foodly.offline.sync()
  expect(answers).toEqual([null, null, null, null])
  await foodly.updateMe({ name: 'Neu' })
  answers.length = 0
  await foodly.offline.sync()
  expect(answers.filter((a) => a !== null)).toHaveLength(1)
})

it('measures the bytes per sync (#626)', async () => {
  const { foodly } = await synced()
  const measure = async () => {
    requests = []
    await foodly.offline.sync()
    return { requests: requests.length, bytes: requests.reduce((n, r) => n + r.bytes, 0) }
  }
  const unchanged = await measure()
  data.tags = list([...items('tags'), { id: 'Neu', svg: null }])
  const oneChange = await measure()
  now += DAY
  const before = await measure()
  // The PR's numbers: VITE_SYNC_MEASURE=1 npx vitest run src/api/index.catalogSync.test.ts
  if (import.meta.env.VITE_SYNC_MEASURE) console.log(JSON.stringify({ before, unchanged, oneChange }))
  expect(unchanged.bytes).toBe(0)
  expect(oneChange.bytes).toBeLessThan(before.bytes)
})
