// Offline editing through `foodly.*` (O3). Each load() is a fresh module graph, like a reload.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi, type MockInstance } from 'vitest'
import { jsonResponse, seedSession } from '../test/auth'
import { nutritionView } from '../nutrition/compute'
import { ingredient } from '../test/ingredients'
import { toCreateRecipe, toDraft } from '../editor/draft'
import type { CreateRecipe } from './protocol'
import { clearOfflineStore, offlinePut } from './offline/db'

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

const FLOUR = {
  id: 1,
  ingredient: { id: 7, name: 'Mehl' },
  text: null,
  amount: '200',
  amountPrefix: null,
  unit: 'g',
  displayName: null,
}
const NO_VALUES = {
  kcal: null,
  fat: null,
  saturatedFat: null,
  carbs: null,
  sugar: null,
  protein: null,
  fiber: null,
  salt: null,
}

const body = (name: string): CreateRecipe => ({
  name,
  tags: [],
  source: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: null,
  sizeText: null,
  sizeNote: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [],
})

let fetchSpy: MockInstance<typeof fetch>
let online = true
const writes: string[] = []
const serverNotes = new Map<number, string>()
const serverComments: { id: number; user: number; text: string; createdAt: string }[] = []
const serverTags = new Map<number, string[]>()
// The user's categories on the server: id → recipe ids (#637).
const serverCategories = new Map<number, number[]>()
let refuse: { status: number; code: string } | null = null
const categoryOf = (id: number) => ({
  id,
  user: ME,
  name: `K${id}`,
  recipes: serverCategories.get(id) ?? [],
  order: null,
  color: '#16a34a',
  colorLight: null,
  colorDark: null,
})

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  seedSession({ userId: ME })
  online = true
  writes.length = 0
  serverNotes.clear()
  serverComments.length = 0
  serverTags.clear()
  serverCategories.clear()
  refuse = null
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const sent = init?.body ? (JSON.parse(String(init.body)) as { name?: string; rating?: number }) : undefined
    // The recipe search is a read sent as POST (the sync's fill uses it, #556).
    if (method !== 'GET' && !url.includes('/recipes/search'))
      writes.push(
        `${method} ${url.replace(/^.*\/api\/v1/, '')}${sent?.name ? ` ${sent.name}` : ''}${sent?.rating ? ` ${sent.rating}` : ''}`,
      )
    if (/\/recipes\/\d+\/ratings\/me$/.test(url))
      return method === 'DELETE' ? jsonResponse(204) : jsonResponse(200, { user: ME, rating: sent?.rating })
    if (method === 'POST' && url.endsWith('/recipes')) return jsonResponse(201, recipe(42, sent?.name))
    const text = (sent as { text?: string } | undefined)?.text ?? ''
    const note = url.match(/\/recipes\/(\d+)\/notes\/me$/)
    if (note) {
      if (method === 'PUT') serverNotes.set(Number(note[1]), text)
      return jsonResponse(200, { text: serverNotes.get(Number(note[1])) ?? '', updatedAt: null })
    }
    if (/\/recipes\/\d+\/comments(\?.*)?$/.test(url)) {
      if (method !== 'POST') return jsonResponse(200, { data: serverComments, cursor: null })
      const comment = { id: serverComments.length + 1, user: ME, text, createdAt: '' }
      serverComments.push(comment)
      return jsonResponse(201, comment)
    }
    const commentDelete = url.match(/\/recipes\/\d+\/comments\/(\d+)$/)
    if (commentDelete) {
      serverComments.splice(
        serverComments.findIndex((c) => c.id === Number(commentDelete[1])),
        1,
      )
      return jsonResponse(204)
    }
    if (/\/categories\?page=/.test(url))
      return jsonResponse(200, { data: [...serverCategories.keys()].map(categoryOf), cursor: null })
    const categoryRecipes = url.match(/\/categories\/(\d+)\/recipes$/)
    if (categoryRecipes && method === 'PUT') {
      const ids = (sent as unknown as { recipeIds: number[] }).recipeIds
      serverCategories.set(Number(categoryRecipes[1]), ids)
      writes[writes.length - 1] += ` [${ids.join(',')}]`
      return jsonResponse(200, categoryOf(Number(categoryRecipes[1])))
    }
    const categoryRecipe = url.match(/\/categories\/(\d+)\/recipes\/(\d+)$/)
    if (categoryRecipe) {
      const [id, recipeId] = [Number(categoryRecipe[1]), Number(categoryRecipe[2])]
      if (refuse) return jsonResponse(refuse.status, { error: { code: refuse.code, message: 'refused' } })
      const others = (serverCategories.get(id) ?? []).filter((r) => r !== recipeId)
      serverCategories.set(id, method === 'PUT' ? [...others, recipeId] : others)
      return method === 'PUT' ? jsonResponse(200, categoryOf(id)) : jsonResponse(204)
    }
    // Free tags (#567): a save creates them, GET /tags lists the ones on the user's recipes.
    if (url.endsWith('/tags?sort=usage'))
      return jsonResponse(200, { data: [...new Set([...serverTags.values()].flat())].map((id) => ({ id, svg: null })) })
    const match = url.match(/\/recipes\/(\d+)$/)
    const withTags = (id: number, name?: string) => ({ ...recipe(id, name), tags: serverTags.get(id) ?? [] })
    if (match && method === 'PUT') {
      serverTags.set(Number(match[1]), (sent as { tags?: string[] }).tags ?? [])
      return jsonResponse(200, withTags(Number(match[1]), sent?.name))
    }
    if (match) return jsonResponse(200, withTags(Number(match[1])))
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
  it('the export takes recipes created offline and leaves out deleted ones before the upload (#646)', async () => {
    enableOffline()
    const foodly = await load()
    online = false
    const created = await foodly.createRecipe(body('neu'))
    await foodly.deleteRecipe(6)
    online = true
    fetchSpy.mockImplementation(async () => jsonResponse(200, { data: [recipe(5), recipe(6)], cursor: null }))

    const list = await foodly.listRecipesForExport()
    expect(list.map((r) => r.name)).toEqual(['R5', 'neu'])
    expect((await foodly.getRecipeForExport(created.id)).name).toBe('neu')
  })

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

  it('a stored recipe and a waiting queue from before #971 and #972 still work, free-text time and nutrition are not sent', async () => {
    enableOffline()
    const old = { time: '20 min + {Kochzeit} 25 min', nutrition: { kcal: 1, fat: 1, carbs: 1, protein: 1 } }
    await offlinePut('recipes', `${ME}:5`, {
      userId: ME,
      recipe: { ...recipe(5), ...old, sections: [{ id: 1, name: null, steps: [], ingredients: [FLOUR] }] },
      lastOpened: 1,
      pinned: false,
      bytes: 100,
    })
    await offlinePut('queue', String(ME), [
      { seq: 1, kind: 'create', tempId: -1, input: { ...body('alt neu'), ...old } },
      { seq: 2, kind: 'update', id: 6, input: { ...body('alt geändert'), ...old } },
    ])
    const foodly = await load()
    online = false
    const stored = await foodly.getRecipe(5)
    // Shown are the values of the ingredients: 200 g at 348 kcal per 100 g.
    const flour = ingredient(7, 'Mehl', { nutritionPer100g: { ...NO_VALUES, kcal: 348 } })
    expect(nutritionView(stored, 1, { 7: flour }).total.kcal).toBe(696)
    await foodly.updateRecipe(5, toCreateRecipe(toDraft(stored)))

    online = true
    await foodly.offline.upload()
    expect(writes).toEqual(['POST /recipes alt neu', 'PUT /recipes/6 alt geändert', 'PUT /recipes/5 R5'])
    const bodies = fetchSpy.mock.calls.flatMap(([, init]) => (init?.body ? [String(init.body)] : []))
    expect(bodies).toHaveLength(3)
    for (const sent of bodies) {
      expect(JSON.parse(sent)).not.toHaveProperty('time')
      expect(JSON.parse(sent)).not.toHaveProperty('nutrition')
    }
    expect(foodly.offline.conflicts()).toEqual([])
  })

  it('an alias as the shown name is kept offline and uploaded (#608)', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)

    online = false
    const line = { ingredient: 7, text: null, amount: '200', amountPrefix: null, unit: 'g', displayName: 'Mehl' }
    await foodly.updateRecipe(5, { ...body('Brot'), sections: [{ name: null, steps: [], ingredients: [line] }] })
    expect((await foodly.getRecipe(5)).sections[0].ingredients[0].displayName).toBe('Mehl')

    online = true
    await foodly.offline.upload()
    const put = fetchSpy.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(JSON.parse(String(put?.[1]?.body)).sections[0].ingredients[0].displayName).toBe('Mehl')
  })

  it('a decimal size and its note are kept offline and uploaded (#635)', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)

    online = false
    const size = { sizeNumber: 2.5, sizeNote: '1 Auflaufform (30×20 cm)' }
    await foodly.updateRecipe(5, { ...body('Auflauf'), ...size })
    expect(await foodly.getRecipe(5)).toMatchObject(size)

    online = true
    await foodly.offline.upload()
    const put = fetchSpy.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(JSON.parse(String(put?.[1]?.body))).toMatchObject(size)
  })

  it('a tag created offline stays in the tag catalog, also after a restart, and is on the recipe after the upload (#568)', async () => {
    enableOffline()
    let foodly = await load()
    await foodly.getRecipe(5)
    expect(await foodly.listTags()).toEqual([])

    online = false
    await foodly.updateRecipe(5, { ...body('mit Tag'), tags: ['Meal Prep'] })
    expect((await foodly.listTags()).map((t) => t.id)).toEqual(['Meal Prep'])
    foodly = await load()
    expect((await foodly.listTags()).map((t) => t.id)).toEqual(['Meal Prep'])

    online = true
    await foodly.offline.upload()
    expect(writes).toEqual(['PUT /recipes/5 mit Tag'])
    expect((await foodly.getRecipe(5)).tags).toEqual(['Meal Prep'])
    expect(await foodly.listTags()).toEqual([{ id: 'Meal Prep', svg: null }])
  })

  it('a tag variant created offline keeps its id through the sync: name and ref, nothing the server hands out (#772)', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)
    expect(await foodly.listTags()).toEqual([])

    online = false
    await foodly.updateRecipe(5, { ...body('mit Symbol'), tags: ['Vegan~fluent:1f331'] })
    expect((await foodly.listTags()).map((t) => t.id)).toEqual(['Vegan~fluent:1f331'])

    online = true
    await foodly.offline.upload()
    expect(serverTags.get(5)).toEqual(['Vegan~fluent:1f331'])
    expect((await foodly.getRecipe(5)).tags).toEqual(['Vegan~fluent:1f331'])
    expect((await foodly.listTags()).map((t) => t.id)).toEqual(['Vegan~fluent:1f331'])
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

  it('categories picked for a recipe created offline: queued under the temp id, set with the real one after the sync (#637)', async () => {
    serverCategories.set(7, [3])
    serverCategories.set(8, [])
    enableOffline()
    const foodly = await load()
    // Opened once online, so the category list is stored for offline.
    await foodly.listCategories()
    online = false
    const created = await foodly.createRecipe(body('neu'))

    // As the editor does after Anlegen: read the list, then one category after the other.
    for (const c of await foodly.listCategories()) await foodly.addToCategory(c.id, created.id)

    // Both stored lists hold the temp id, so list and sidebar sort the recipe in while still offline.
    expect((await foodly.listCategories()).map((c) => c.recipes)).toEqual([[3, created.id], [created.id]])
    expect(writes).toEqual([])

    online = true
    await foodly.offline.sync()
    expect(writes).toEqual(['POST /recipes neu', 'PUT /categories/7/recipes/42', 'PUT /categories/8/recipes/42'])
  })

  it('two devices put different recipes into a category, one of them offline: both stay (#885)', async () => {
    serverCategories.set(7, [3, 9])
    enableOffline()
    const foodly = await load()
    await foodly.listCategories()
    online = false
    expect((await foodly.addToCategory(7, 5)).recipes).toEqual([3, 9, 5])
    await foodly.removeFromCategory(7, 9)
    expect((await foodly.listCategories())[0].recipes).toEqual([3, 5])
    expect(writes).toEqual([])
    // The other device meanwhile.
    serverCategories.set(7, [3, 9, 4])

    online = true
    await foodly.offline.sync()
    expect(writes).toEqual(['PUT /categories/7/recipes/5', 'DELETE /categories/7/recipes/9'])
    expect(serverCategories.get(7)).toEqual([3, 4, 5])
    expect((await foodly.listCategories())[0].recipes).toEqual([3, 4, 5])
  })

  it('online with waiting changes, the lists show them although the server lacks them (#899)', async () => {
    serverCategories.set(7, [3])
    enableOffline('wifi')
    Object.defineProperty(navigator, 'connection', { value: { type: 'cellular' }, configurable: true })
    onTestFinished(() => {
      Object.defineProperty(navigator, 'connection', { value: undefined, configurable: true })
    })
    const foodly = await load()
    await foodly.listCategories()
    online = false
    await foodly.addToCategory(7, 6)
    online = true
    // Another recipe goes straight to the server.
    expect((await foodly.addToCategory(7, 8)).recipes).toEqual([3, 8, 6])
    expect(writes).toEqual(['PUT /categories/7/recipes/8'])
    expect((await foodly.listCategories())[0].recipes).toEqual([3, 8, 6])
    // The same one waits its turn.
    await foodly.removeFromCategory(7, 6)
    expect(writes).toHaveLength(1)
    expect((await foodly.listCategories())[0].recipes).toEqual([3, 8])
    // Deleting the recipe takes its waiting change along instead of overtaking it.
    await foodly.addToCategory(7, 5)
    online = false
    await foodly.addToCategory(7, 9)
    online = true
    await foodly.deleteRecipe(9)
    expect(writes).toEqual(['PUT /categories/7/recipes/8', 'PUT /categories/7/recipes/5'])
    expect((await foodly.listCategories())[0].recipes).toEqual([3, 8, 5])
  })

  it('a list still waiting from before the update is uploaded, a new change after it (#885)', async () => {
    serverCategories.set(7, [3])
    enableOffline('wifi')
    let foodly = await load()
    await foodly.listCategories()
    await offlinePut('queue', String(ME), [{ seq: 1, kind: 'categoryRecipes', categoryId: 7, recipeIds: [3, 4] }])
    foodly = await load()
    online = false
    expect((await foodly.listCategories())[0].recipes).toEqual([3, 4])
    online = true
    await foodly.addToCategory(7, 5)
    await foodly.offline.upload()
    expect(writes).toEqual(['PUT /categories/7/recipes [3,4]', 'PUT /categories/7/recipes/5'])
    expect(foodly.offline.queueState()).toEqual({ pending: 0, failed: null })
  })

  it('a change the server refuses, e.g. after losing the role, becomes a conflict entry (#885)', async () => {
    serverCategories.set(7, [3])
    enableOffline()
    const foodly = await load()
    await foodly.listCategories()
    await foodly.getRecipe(5)
    online = false
    await foodly.addToCategory(7, 5)
    online = true
    refuse = { status: 403, code: 'FORBIDDEN' }
    await foodly.offline.upload()
    expect(foodly.offline.conflicts()).toMatchObject([
      {
        name: 'R5',
        action: 'Zu „K7“ hinzufügen',
        message: 'Du darfst in dieser Kategorie nichts mehr hinzufügen.',
        recipeId: null,
      },
    ])
    expect((await foodly.listCategories())[0].recipes).toEqual([3])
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
    await expect(foodly.copyRecipe(5, body('x'))).rejects.toThrow('Offline nicht möglich')
  })
})

// The note and comments go to the server in the background after the upload.
async function settleOfflineWrites() {
  await (await import('./index')).settleOfflineWrites()
}

describe('stub data of a recipe created offline (REST, #452)', () => {
  async function loadAsMe() {
    const foodly = await load()
    ;(await import('./stubs')).setStubUser(ME)
    return foodly
  }

  it('rating, note and comments written under the temp id go to the server after the upload', async () => {
    enableOffline()
    const foodly = await loadAsMe()
    online = false
    const created = await foodly.createRecipe(body('neu'))
    await foodly.setMyNote(created.id, 'offline notiert')
    await foodly.setMyRating(created.id, 4)
    await foodly.addComment(created.id, 'offline kommentiert')
    expect(await foodly.listComments(created.id)).toHaveLength(1)

    online = true
    await foodly.offline.sync()
    await settleOfflineWrites()
    expect(foodly.offline.resolveId(created.id)).toBe(42)
    // The rating is queued like any write; note and comments follow right after the create.
    expect(writes).toEqual([
      'POST /recipes neu',
      'PUT /recipes/42/notes/me',
      'POST /recipes/42/comments',
      'PUT /recipes/42/ratings/me 4',
    ])
    expect(foodly.offline.queueState().pending).toBe(0)
    expect(await foodly.getMyNote(42)).toBe('offline notiert')
    // The old id (an open page, a stale link) reads and writes the server's data.
    expect(await foodly.getMyNote(created.id)).toBe('offline notiert')
    const [comment] = await foodly.listComments(created.id)
    expect(comment.text).toBe('offline kommentiert')
    await foodly.deleteComment(created.id, comment.id)
    expect(await foodly.listComments(42)).toEqual([])
    expect(localStorage.getItem('foodly.stub.comments')).toBe('{}')
  })

  it('after a reload the old id still reads the note from the server', async () => {
    enableOffline()
    let foodly = await loadAsMe()
    online = false
    const created = await foodly.createRecipe(body('neu'))
    await foodly.setMyNote(created.id, 'offline notiert')
    online = true
    await foodly.offline.sync()
    await settleOfflineWrites()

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

describe('baseUpdatedAt (REST, #558)', () => {
  const T0 = '2026-12-16T10:00:00.123456+00:00'
  const T1 = '2026-12-16T10:05:00.000001+00:00'
  const FOREIGN = '2026-12-16T10:03:00.000000+00:00'
  let serverStamp: string
  let bodies: Record<string, unknown>[]

  beforeEach(() => {
    serverStamp = T0
    bodies = []
    const fallback = fetchSpy.getMockImplementation()!
    fetchSpy.mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (!/\/recipes\/5$/.test(url)) return fallback(input, init)
      if (method === 'GET') return jsonResponse(200, { ...recipe(5), updatedAt: serverStamp })
      const sent = JSON.parse(String(init!.body)) as { name: string; baseUpdatedAt?: string }
      bodies.push(sent)
      if (sent.baseUpdatedAt !== undefined && sent.baseUpdatedAt !== serverStamp)
        return jsonResponse(409, { error: { code: 'STALE_RECIPE', message: 'recipe was changed in the meantime' } })
      serverStamp = serverStamp === T0 ? T1 : `${serverStamp}x`
      return jsonResponse(200, { ...recipe(5, sent.name), updatedAt: serverStamp })
    })
  })

  it('sends the base with a live PUT, none when no updatedAt is known', async () => {
    const foodly = await load()
    await foodly.updateRecipe(5, body('ohne'))
    expect(bodies[0]).not.toHaveProperty('baseUpdatedAt')
    await foodly.updateRecipe(5, body('mit'), { baseUpdatedAt: T1 })
    expect(bodies[1]).toMatchObject({ baseUpdatedAt: T1 })
  })

  it('a live PUT on a recipe changed elsewhere becomes a conflict entry, also without offline mode', async () => {
    const foodly = await load()
    serverStamp = FOREIGN
    const events: unknown[] = []
    onTestFinished(foodly.offline.onQueueEvent((e) => events.push(e)))

    await expect(foodly.updateRecipe(5, body('meins'), { baseUpdatedAt: T0 })).rejects.toMatchObject({
      status: 409,
      code: 'STALE_RECIPE',
    })
    expect(foodly.offline.conflicts()).toEqual([
      expect.objectContaining({
        recipeId: 5,
        name: 'meins',
        message: 'Das Rezept wurde inzwischen an anderer Stelle geändert.',
        status: 409,
      }),
    ])
    expect(events).toEqual([expect.objectContaining({ type: 'conflict', kind: 'update' })])
  })

  it('offline edited, changed on the server meanwhile: the upload gives a conflict entry and the queue goes on', async () => {
    enableOffline()
    const foodly = await load()
    const loaded = await foodly.getRecipe(5)
    expect(loaded.updatedAt).toBe(T0)

    online = false
    // The local answer keeps the server stamp the edit builds on, so the editor carries it on.
    const local = await foodly.updateRecipe(5, body('offline'), { baseUpdatedAt: T0 })
    expect(local.updatedAt).toBe(T0)
    await foodly.deleteRecipe(6)
    serverStamp = FOREIGN

    online = true
    await foodly.offline.upload()
    expect(bodies).toEqual([expect.objectContaining({ name: 'offline', baseUpdatedAt: T0 })])
    expect(writes).toContain('DELETE /recipes/6')
    expect(foodly.offline.queueState()).toEqual({ pending: 0, failed: null })
    expect(foodly.offline.conflicts()).toEqual([
      expect.objectContaining({ recipeId: 5, message: 'Das Rezept wurde inzwischen an anderer Stelle geändert.' }),
    ])
  })

  it('offline edits then back online: the next live save builds on our own upload, not on a conflict', async () => {
    enableOffline()
    const foodly = await load()
    await foodly.getRecipe(5)
    online = false
    const local = await foodly.updateRecipe(5, body('offline'), { baseUpdatedAt: T0 })
    online = true
    await foodly.offline.upload()
    // The editor still holds T0 from the local answer.
    const saved = await foodly.updateRecipe(5, body('online'), { baseUpdatedAt: local.updatedAt ?? undefined })
    expect(bodies.map((b) => b.baseUpdatedAt)).toEqual([T0, T1])
    expect(saved.name).toBe('online')
    expect(foodly.offline.conflicts()).toEqual([])
  })
})
