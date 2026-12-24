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

const callsOf = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map(([url, init]) => {
    const req = init as RequestInit | undefined
    return { url: String(url), method: req?.method ?? 'GET', body: req?.body ? JSON.parse(String(req.body)) : null }
  })

it('setEditors, setViewers and setGroupShares PUT their lists and answer all four', async () => {
  const members = { editors: [2], viewers: [3], editorGroups: [4], viewerGroups: [9] }
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(jsonResponse(200, members)))
  await expect(foodly.setEditors(5, [2])).resolves.toEqual(members)
  await foodly.setViewers(5, [3])
  await expect(foodly.setGroupShares(5, { editors: [4], viewers: [9] })).resolves.toEqual(members)
  expect(callsOf(fetchSpy)).toEqual([
    { url: '/api/v1/recipes/5/editors', method: 'PUT', body: { userIds: [2] } },
    { url: '/api/v1/recipes/5/viewers', method: 'PUT', body: { userIds: [3] } },
    { url: '/api/v1/recipes/5/groups', method: 'PUT', body: { editors: [4], viewers: [9] } },
  ])
})

it('getRecipeShares reads the lists from the server; one from before group shares has none', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    Promise.resolve(jsonResponse(200, { id: 5, owner: 1, editors: [2], viewers: [], viewerGroups: [4] })),
  )
  await expect(foodly.getRecipeShares(5)).resolves.toEqual({
    editors: [2],
    viewers: [],
    editorGroups: [],
    viewerGroups: [4],
  })
})

it('searchUsers asks /users/search with the encoded term', async () => {
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(jsonResponse(200, { data: [{ id: 2, name: 'Mara', profilePicture: null }] }))
  await expect(foodly.searchUsers('Ma ra')).resolves.toEqual([{ id: 2, name: 'Mara', profilePicture: null }])
  expect(callsOf(fetchSpy)[0].url).toBe('/api/v1/users/search?q=Ma%20ra&limit=10')
})

it('listGroups reads GET /groups', async () => {
  const group = { id: 1, name: 'WG', owner: 1, members: [2] }
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, { data: [group] }))
  await expect(foodly.listGroups()).resolves.toEqual([group])
  expect(callsOf(fetchSpy)[0].url).toBe('/api/v1/groups')
})
