// Leaving a group or a recipe's share over REST (#544).
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { foodly } from './index'
import { jsonResponse, seedSession } from '../test/auth'

// The mode is read when the modules load, so pin REST before the imports run.
vi.hoisted(() => vi.stubEnv('VITE_MOCK', ''))
afterAll(() => vi.unstubAllEnvs())

const offline = vi.hoisted(() => ({
  isOffline: vi.fn(() => false),
  removeCachedRecipe: vi.fn(() => Promise.resolve()),
}))
vi.mock('./offline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./offline')>()),
  isOffline: offline.isOffline,
  removeCachedRecipe: offline.removeCachedRecipe,
}))

beforeEach(() => {
  seedSession()
  offline.isOffline.mockReturnValue(false)
  offline.removeCachedRecipe.mockClear()
})
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

const notFound = () => jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'Not found' } })
const requests = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map(([url, init]) => [(init as RequestInit | undefined)?.method, String(url)])

it('leaves a group and a recipe with DELETE …/members/me', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(jsonResponse(204)))
  await foodly.leaveGroup(4)
  await foodly.leaveRecipe(7)
  expect(requests(fetchSpy)).toEqual([
    ['DELETE', '/api/v1/groups/4/members/me'],
    ['DELETE', '/api/v1/recipes/7/members/me'],
  ])
})

it('drops the offline copy (and with it the pin) once the recipe is left', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(204))
  await foodly.leaveRecipe(7)
  expect(offline.removeCachedRecipe).toHaveBeenCalledWith(1, 7)
})

it('takes a 404 as already left, and drops the offline copy then too', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(notFound()))
  await expect(foodly.leaveGroup(4)).resolves.toBeUndefined()
  await expect(foodly.leaveRecipe(7)).resolves.toBeUndefined()
  expect(offline.removeCachedRecipe).toHaveBeenCalledWith(1, 7)
})

it('passes other failures on and keeps the offline copy', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    Promise.resolve(jsonResponse(409, { error: { code: 'CONFLICT', message: 'Owner' } })),
  )
  await expect(foodly.leaveGroup(4)).rejects.toMatchObject({ status: 409 })
  await expect(foodly.leaveRecipe(7)).rejects.toMatchObject({ status: 409 })
  expect(offline.removeCachedRecipe).not.toHaveBeenCalled()
})

it('refuses offline without sending or queueing anything', async () => {
  offline.isOffline.mockReturnValue(true)
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
  await expect(foodly.leaveGroup(4)).rejects.toThrow('Offline nicht möglich')
  await expect(foodly.leaveRecipe(7)).rejects.toThrow('Offline nicht möglich')
  expect(fetchSpy).not.toHaveBeenCalled()
  expect(offline.removeCachedRecipe).not.toHaveBeenCalled()
})
