import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { foodly } from './index'
import { jsonResponse, seedSession } from '../test/auth'

// The mode is read when the modules load, so pin REST before the imports run.
vi.hoisted(() => vi.stubEnv('VITE_MOCK', ''))
afterAll(() => vi.unstubAllEnvs())

beforeEach(() => {
  seedSession()
})
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

const group = { id: 4, name: 'WG', owner: 1, members: [2] }
const callsOf = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map(([url, init]) => {
    const req = init as RequestInit | undefined
    return [req?.method ?? 'GET', String(url), req?.body ? JSON.parse(String(req.body)) : null]
  })

it('reads, creates, updates and deletes groups over REST', async () => {
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation((_url, init) =>
      Promise.resolve(init?.method === 'DELETE' ? jsonResponse(204) : jsonResponse(200, group)),
    )
  await expect(foodly.getGroup(4)).resolves.toEqual(group)
  await foodly.createGroup({ name: 'WG', members: [2] })
  await foodly.updateGroup(4, { name: 'WG 2' })
  await foodly.deleteGroup(4)
  expect(callsOf(fetchSpy)).toEqual([
    ['GET', '/api/v1/groups/4', null],
    ['POST', '/api/v1/groups', { name: 'WG', members: [2] }],
    ['PUT', '/api/v1/groups/4', { name: 'WG 2' }],
    ['DELETE', '/api/v1/groups/4', null],
  ])
})

it('getGroup answers null for a 404 and throws on other failures', async () => {
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'Group not found' } }))
    .mockResolvedValueOnce(jsonResponse(500, { error: { code: 'X', message: 'boom' } }))
  await expect(foodly.getGroup(4)).resolves.toBeNull()
  await expect(foodly.getGroup(4)).rejects.toMatchObject({ status: 500 })
})

it('sends filters.group with the recipe search', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, { data: [], cursor: null }))
  await foodly.searchRecipes({ filters: { group: 4 } }, 1)
  expect(callsOf(fetchSpy)[0][2]).toEqual({ filters: { group: 4 } })
})
