// Offline editing through `foodly.*` (O3). Each load() is a fresh module graph, like a reload.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi, type MockInstance } from 'vitest'
import { jsonResponse, seedSession } from '../test/auth'
import type { CreateRecipe } from './protocol'
import { clearOfflineStore } from './offline/db'

const ME = 1

function recipe(id: number, name = `R${id}`) {
  return {
    id,
    owner: ME,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name,
    tags: [],
    source: null,
    rating: [],
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: null,
    sizeText: null,
    mainImage: null,
    images: [],
    sections: [],
    notes: [],
  }
}

const body = (name: string): CreateRecipe => ({
  name,
  tags: [],
  source: null,
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: null,
  sizeText: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [],
})

let fetchSpy: MockInstance<typeof fetch>
let online = true
const writes: string[] = []

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  seedSession({ userId: ME })
  online = true
  writes.length = 0
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const sent = init?.body ? (JSON.parse(String(init.body)) as { name?: string; rating?: number }) : undefined
    if (method !== 'GET')
      writes.push(
        `${method} ${url.replace(/^.*\/api\/v1/, '')}${sent?.name ? ` ${sent.name}` : ''}${sent?.rating ? ` ${sent.rating}` : ''}`,
      )
    if (/\/recipes\/\d+\/ratings\/me$/.test(url))
      return method === 'DELETE' ? jsonResponse(204) : jsonResponse(200, { user: ME, rating: sent?.rating })
    if (method === 'POST' && url.endsWith('/recipes')) return jsonResponse(201, recipe(42, sent?.name))
    const match = url.match(/\/recipes\/(\d+)$/)
    if (match && method === 'PUT') return jsonResponse(200, recipe(Number(match[1]), sent?.name))
    if (match) return jsonResponse(200, recipe(Number(match[1])))
    throw new Error(`unexpected fetch ${method} ${url}`)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function load() {
  vi.stubEnv('VITE_MOCK', '')
  vi.resetModules()
  return (await import('./index')).foodly
}

const enableOffline = (upload: 'wifi' | 'mobile' = 'mobile') =>
  localStorage.setItem('foodly.offline.settings', JSON.stringify({ enabled: true, upload, download: 'mobile' }))

describe('offline editing (REST)', () => {
  it('an offline edit is visible at once and uploads as one PUT when back online', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)

    online = false
    fetchSpy.mockClear()
    await foodly.updateRecipe(5, body('eins'))
    await foodly.updateRecipe(5, body('zwei'))
    expect(fetchSpy).not.toHaveBeenCalled()
    expect((await foodly.getRecipe(5)).name).toBe('zwei')
    expect(foodly.offline.queueState().pending).toBe(1)

    online = true
    await foodly.offline.upload()
    expect(writes).toEqual(['PUT /recipes/5 zwei'])
    expect(foodly.offline.queueState().pending).toBe(0)
  })

  it('an offline rating shows at once and uploads through the rating endpoint (#476)', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)

    online = false
    fetchSpy.mockClear()
    expect((await foodly.setMyRating(5, 4)).rating).toEqual([{ user: ME, rating: 4 }])
    expect(fetchSpy).not.toHaveBeenCalled()

    online = true
    await foodly.offline.upload()
    expect(writes).toEqual(['PUT /recipes/5/ratings/me 4'])

    online = false
    await foodly.clearMyRating(5)
    online = true
    await foodly.offline.upload()
    expect(writes).toEqual(['PUT /recipes/5/ratings/me 4', 'DELETE /recipes/5/ratings/me'])
    expect(foodly.offline.queueState().pending).toBe(0)
  })

  it('a recipe created offline opens under its temp id and has the real id after the sync', async () => {
    enableOffline()
    const foodly = await load()
    online = false
    const created = await foodly.createRecipe(body('neu'))
    expect(created.id).toBeLessThan(0)
    expect((await foodly.getRecipe(created.id)).name).toBe('neu')
    await foodly.updateRecipe(created.id, body('neu 2'))

    online = true
    await foodly.offline.sync()
    expect(writes).toEqual(['POST /recipes neu 2'])
    expect(foodly.offline.resolveId(created.id)).toBe(42)
    expect((await foodly.getRecipe(created.id)).id).toBe(42)
    // An edit through the old id goes to the real recipe.
    await foodly.updateRecipe(created.id, body('neu 3'))
    expect(writes).toContain('PUT /recipes/42 neu 3')
  })

  it('online with the upload not allowed, a recipe keeps its local edits', async () => {
    enableOffline('wifi')
    // jsdom reports no connection type, which counts as Wi-Fi (#362).
    Object.defineProperty(navigator, 'connection', { value: { type: 'cellular' }, configurable: true })
    onTestFinished(() => {
      Object.defineProperty(navigator, 'connection', { value: undefined, configurable: true })
    })
    const foodly = await load()
    await foodly.getRecipe(5)
    online = false
    await foodly.updateRecipe(5, body('lokal'))

    online = true
    fetchSpy.mockClear()
    expect((await foodly.getRecipe(5)).name).toBe('lokal')
    expect(fetchSpy).not.toHaveBeenCalled()
    // Further edits join the queue instead of overtaking it.
    await foodly.updateRecipe(5, body('lokal 2'))
    expect(writes).toEqual([])
    expect(foodly.offline.queueState().pending).toBe(1)
  })

  it('a write that fails at the network level is queued, the state switches to offline', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)
    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'))
    expect((await foodly.updateRecipe(5, body('weg'))).name).toBe('weg')
    expect(foodly.offline.isOffline()).toBe(true)
    expect(foodly.offline.queueState().pending).toBe(1)
  })

  it('an edit dropped before it reaches the queue leaves neither an op nor a local change (#427)', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)
    online = false
    const editor = new AbortController()

    const save = foodly.updateRecipe(5, body('verworfen'), { signal: editor.signal })
    editor.abort()

    await expect(save).rejects.toThrow()
    expect(foodly.offline.queueState().pending).toBe(0)
    expect((await foodly.getRecipe(5)).name).toBe('R5')
  })

  it('without offline mode, writes behave as before', async () => {
    const foodly = await load()
    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(foodly.updateRecipe(5, body('x'))).rejects.toThrow()
  })

  it('image upload and copy are refused offline', async () => {
    enableOffline()
    const foodly = await load()
    online = false
    await expect(foodly.uploadImage(new Blob())).rejects.toThrow('Offline nicht möglich')
    await expect(foodly.copyRecipe(5)).rejects.toThrow('Offline nicht möglich')
  })
})

describe('stub data of a recipe created offline (REST, #452)', () => {
  async function loadAsMe() {
    const foodly = await load()
    ;(await import('./stubs')).setStubUser(ME)
    return foodly
  }

  it('note, rating and comments written under the temp id belong to the real id after the upload', async () => {
    enableOffline()
    const foodly = await loadAsMe()
    online = false
    const created = await foodly.createRecipe(body('neu'))
    await foodly.setMyNote(created.id, 'offline notiert')
    await foodly.setMyRating(created.id, 4)
    const comment = await foodly.addComment(created.id, 'offline kommentiert')

    online = true
    await foodly.offline.sync()
    expect(foodly.offline.resolveId(created.id)).toBe(42)
    // The rating goes to the server under the real id, after the create.
    expect(writes).toEqual(['POST /recipes neu', 'PUT /recipes/42/ratings/me 4'])
    expect(foodly.offline.queueState().pending).toBe(0)
    expect(await foodly.getMyNote(42)).toBe('offline notiert')
    expect((await foodly.listComments(42)).map((c) => c.text)).toEqual(['offline kommentiert'])
    // The old id (an open page, a stale link) reads and writes the same data.
    expect(await foodly.getMyNote(created.id)).toBe('offline notiert')
    await foodly.deleteComment(created.id, comment.id, ME)
    expect(await foodly.listComments(42)).toEqual([])
  })

  it('after a reload the old id still finds the moved data', async () => {
    enableOffline()
    let foodly = await loadAsMe()
    online = false
    const created = await foodly.createRecipe(body('neu'))
    await foodly.setMyNote(created.id, 'offline notiert')
    online = true
    await foodly.offline.sync()

    foodly = await loadAsMe()
    expect(await foodly.getMyNote(created.id)).toBe('offline notiert')
  })

  it('after „Cache leeren“ a new offline recipe shows no note or rating of an earlier one', async () => {
    enableOffline()
    const foodly = await loadAsMe()
    online = false
    const first = await foodly.createRecipe(body('alt'))
    await foodly.setMyNote(first.id, 'alte Notiz')
    await foodly.setMyRating(first.id, 5)
    await foodly.addComment(first.id, 'alter Kommentar')

    await foodly.offline.clear()
    const next = await foodly.createRecipe(body('neu'))
    expect(next.id).toBe(first.id)
    expect(await foodly.getMyNote(next.id)).toBe('')
    expect((await foodly.getRecipe(next.id)).rating).toEqual([])
    expect(await foodly.listComments(next.id)).toEqual([])
  })
})
