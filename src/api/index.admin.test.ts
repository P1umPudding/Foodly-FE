// foodly.admin over REST (#603, Backend #602): paths, bodies and the paging envelope.
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { foodly } from './index'
import { isAdminOnly } from './admin'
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
    return [req?.method ?? 'GET', String(url), req?.body ? JSON.parse(String(req.body)) : null]
  })

const user = {
  id: 2,
  name: 'Mara',
  email: 'm@x.de',
  createdAt: '',
  disabledAt: null,
  recipeCount: 0,
  groupCount: 0,
  isAdmin: false,
}

it('lists people and groups page by page with the search, the cursor as a number', async () => {
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(jsonResponse(200, { data: [user], cursor: '2' }))
    .mockResolvedValueOnce(jsonResponse(200, { data: [], cursor: null }))
  await expect(foodly.admin.listUsers(' anna & co ', 1)).resolves.toEqual({ items: [user], cursor: 2 })
  await expect(foodly.admin.listGroups('', 3)).resolves.toEqual({ items: [], cursor: null })
  expect(callsOf(fetchSpy)).toEqual([
    ['GET', '/api/v1/admin/users?q=anna%20%26%20co&page=1&limit=20', null],
    ['GET', '/api/v1/admin/groups?q=&page=3&limit=20', null],
  ])
})

it('sends every write to its admin route', async () => {
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation((_url, init) =>
      Promise.resolve(init?.method === 'DELETE' ? jsonResponse(204) : jsonResponse(200, { data: [] })),
    )
  await foodly.admin.updateUser(2, { email: 'neu@x.de' })
  await foodly.admin.resetPassword(2)
  await foodly.admin.disableUser(2)
  await foodly.admin.enableUser(2)
  await foodly.admin.renameGroup(4, 'WG')
  await foodly.admin.setGroupMembers(4, [3, 5])
  await foodly.admin.setGroupOwner(4, 3)
  await foodly.admin.deleteGroup(4)
  await foodly.admin.listInvites()
  await foodly.admin.createInvites({ count: 2, note: 'WG' })
  await foodly.admin.deleteInvite('AB CD')
  expect(callsOf(fetchSpy)).toEqual([
    ['PATCH', '/api/v1/admin/users/2', { email: 'neu@x.de' }],
    ['POST', '/api/v1/admin/users/2/reset-password', null],
    ['POST', '/api/v1/admin/users/2/disable', null],
    ['POST', '/api/v1/admin/users/2/enable', null],
    ['PUT', '/api/v1/admin/groups/4', { name: 'WG' }],
    ['PUT', '/api/v1/admin/groups/4/members', { userIds: [3, 5] }],
    ['PUT', '/api/v1/admin/groups/4/owner', { userId: 3 }],
    ['DELETE', '/api/v1/admin/groups/4', null],
    ['GET', '/api/v1/admin/invites', null],
    ['POST', '/api/v1/admin/invites', { count: 2, note: 'WG' }],
    ['DELETE', '/api/v1/admin/invites/AB%20CD', null],
  ])
})

it('recognises the 403 ADMIN_ONLY and nothing else', async () => {
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(jsonResponse(403, { error: { code: 'ADMIN_ONLY', message: 'Admins only' } }))
    .mockResolvedValueOnce(jsonResponse(403, { error: { code: 'FORBIDDEN', message: 'no' } }))
  const adminOnly = await foodly.admin.listInvites().catch((e: unknown) => e)
  const other = await foodly.admin.listInvites().catch((e: unknown) => e)
  expect(isAdminOnly(adminOnly)).toBe(true)
  expect(isAdminOnly(other)).toBe(false)
})

it('reads the ingredient analysis from its two routes and unwraps `data`', async () => {
  const text = { key: 'zwiebeln', text: 'Zwiebeln', lines: 3, recipes: 2, units: [{ unit: null, lines: 3 }] }
  const usage = { ingredientId: 4, lines: 9, recipes: 7 }
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(jsonResponse(200, { data: [text] }))
    .mockResolvedValueOnce(jsonResponse(200, { data: [usage] }))
  await expect(foodly.admin.ingredientTexts()).resolves.toEqual([text])
  await expect(foodly.admin.ingredientUsage()).resolves.toEqual([usage])
  expect(callsOf(fetchSpy)).toEqual([
    ['GET', '/api/v1/admin/ingredient-texts', null],
    ['GET', '/api/v1/admin/ingredient-usage', null],
  ])
})
