// foodly.deleteImage (#555): DELETE /images/{hash}, except offline or with changes still waiting to go up.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { jsonResponse, seedSession } from '../test/auth'
import { clearOfflineStore } from './offline/db'

let online = true

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  seedSession({ userId: 1 })
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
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

const enableOffline = () =>
  localStorage.setItem(
    'foodly.offline.settings',
    JSON.stringify({ enabled: true, upload: 'mobile', download: 'mobile' }),
  )

it('REST: sends DELETE /images/{hash}', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(204))
  const foodly = await load()
  await foodly.deleteImage('abc')
  const [path, init] = fetchSpy.mock.calls[0]
  expect(String(path)).toMatch(/\/images\/abc$/)
  expect(init?.method).toBe('DELETE')
})

it('deletes nothing offline, with or without offline mode', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(204))
  online = false
  let foodly = await load()
  await foodly.deleteImage('abc')
  enableOffline()
  foodly = await load()
  await foodly.deleteImage('abc')
  expect(fetchSpy).not.toHaveBeenCalled()
})

it('deletes nothing while a change waits in the queue: it may name the image', async () => {
  enableOffline()
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(204))
  const foodly = await load()
  online = false
  await foodly.createRecipe({
    name: 'Offline',
    tags: [],
    source: null,
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: null,
    sizeText: null,
    sizeNote: null,
    notes: [],
    mainImage: 7,
    images: [],
    sections: [],
  })
  online = true
  await foodly.deleteImage('abc')
  expect(fetchSpy.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([])
})

it('mock: the handler answers without an error', async () => {
  const { mockRequest } = await import('../mocks')
  await expect(mockRequest('images.delete', { hash: 'abc' })).resolves.toBeUndefined()
})
