// The delta sync through `foodly.*` (#625): the REST calls it sends, and the same in mock mode.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { recipeInput, SyncServer } from '../test/syncServer'
import { skipMockLatency } from '../test/fastMock'
import { jsonResponse, seedSession } from '../test/auth'
import type { Recipe } from './protocol'
import { clearOfflineStore, offlineGet } from './offline/db'

const ME = 1
let server: SyncServer
let settle: () => Promise<void> = async () => {}
let online = true
let beforeShareAnswer: () => Promise<unknown> = async () => {}

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  seedSession({ userId: ME })
  localStorage.setItem('foodly.offline.settings', JSON.stringify({ enabled: true, images: 'off' }))
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  server = new SyncServer()
  const deps = server.syncDeps(ME)
  const uploads = server.uploadDeps(ME)
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost').pathname.replace('/api/v1', '')
    const recipe = Number(url.match(/^\/recipes\/(\d+)/)?.[1])
    if (url === '/recipes/sync-state') return jsonResponse(200, { data: await deps.getSyncState() })
    if (url === '/recipes/search') return jsonResponse(200, { data: [], cursor: null })
    if (/\/ratings\/me$/.test(url)) {
      const { rating } = JSON.parse(String(init?.body)) as { rating: number }
      await uploads.setRating!(recipe, rating)
      return jsonResponse(200, { user: ME, rating })
    }
    if (/\/editors$/.test(url)) {
      const { userIds } = JSON.parse(String(init?.body)) as { userIds: number[] }
      server.share(recipe, userIds[0], 'editor')
      const answer = { editors: userIds, viewers: [] }
      await beforeShareAnswer()
      return jsonResponse(200, answer)
    }
    if (recipe) return jsonResponse(200, await deps.getRecipe(recipe))
    if (url === '/users/me') return jsonResponse(200, { id: ME, name: 'Me', profilePicture: null })
    return jsonResponse(200, { data: [], cursor: null })
  })
})
afterEach(async () => {
  await settle()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const cached = async (id: number) => (await offlineGet<{ recipe: Recipe }>('recipes', `${ME}:${id}`))?.recipe

async function load(mode: '' | '1') {
  vi.stubEnv('VITE_MOCK', mode)
  vi.resetModules()
  const api = await import('./index')
  settle = api.settleOfflineWrites
  await api.bootstrap()
  return api
}

it('asks GET /recipes/sync-state once and loads only the changed recipe', async () => {
  const [a, b] = [server.create(ME, recipeInput('A')), server.create(ME, recipeInput('B'))]
  const { foodly } = await load('')
  await foodly.getRecipe(a)
  await foodly.getRecipe(b)
  await foodly.offline.sync()

  server.resetCount()
  await foodly.offline.sync()
  expect(server.requests).toEqual(['GET sync-state'])

  server.edit(b, { name: 'B2' })
  server.resetCount()
  await foodly.offline.sync()
  expect(server.requests).toEqual(['GET sync-state', `GET recipe ${b}`])
  online = false
  expect((await foodly.getRecipe(b)).name).toBe('B2')
})

it('a rating made offline is uploaded and the recipe loaded back', async () => {
  const id = server.create(ME, recipeInput('A'))
  const { foodly } = await load('')
  await foodly.getRecipe(id)
  await foodly.offline.sync()
  online = false
  await foodly.setMyRating(id, 4)
  online = true
  await foodly.offline.sync()
  expect(await cached(id)).toEqual(server.view(id, ME))
})

it('a late answer to sharing never passes for the newer server state', async () => {
  const id = server.create(ME, recipeInput('A'))
  const { foodly } = await load('')
  await foodly.getRecipe(id)
  await foodly.offline.sync()
  // Before the answer arrives the new editor leaves again, and a sync already stores that.
  beforeShareAnswer = () => {
    server.share(id, 2, null)
    return foodly.offline.sync()
  }
  await foodly.setEditors(id, [2])
  beforeShareAnswer = async () => {}
  await settle()
  await foodly.offline.sync()
  expect(await cached(id)).toEqual(server.view(id, ME))
})

it('pinning keeps the copy: a waiting offline rating stays in it', async () => {
  const id = server.create(ME, recipeInput('A'))
  const { foodly } = await load('')
  const shown = await foodly.getRecipe(id)
  await foodly.offline.sync()
  online = false
  await foodly.setMyRating(id, 4)
  await foodly.offline.setPinned(shown, true)
  expect(await foodly.offline.isPinned(id)).toBe(true)
  expect(await cached(id)).toMatchObject({ rating: [{ user: ME, rating: 4 }] })
  expect((await cached(id))?.syncVersion).toBeUndefined()
})

it('works the same in mock mode', async () => {
  skipMockLatency()
  const { foodly, socket } = await load('1')
  const request = vi.spyOn(socket, 'request')
  const loads = () => request.mock.calls.filter(([type]) => type === 'recipes.get').length
  const [state] = await foodly.getSyncState()
  await foodly.getRecipe(state.id)
  await foodly.offline.sync()
  request.mockClear()
  await foodly.offline.sync()
  expect(loads()).toBe(0)

  const { mockData } = await import('../mocks')
  mockData.recipes.find((r) => r.id === state.id)!.rating = [{ user: 3, rating: 1 }]
  await foodly.offline.sync()
  expect(loads()).toBe(1)
})
