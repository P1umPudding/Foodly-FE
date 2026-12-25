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

function answer(response: () => Response) {
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(response()))
  return () =>
    spy.mock.calls.map(([url, init]) => [
      init?.method ?? 'GET',
      String(url),
      init?.body ? (JSON.parse(String(init.body)) as unknown) : null,
    ])
}

it('reads and sets who a category is shared with (#877)', async () => {
  const members = { owner: 1, members: [], groups: [] }
  const calls = answer(() => jsonResponse(200, members))
  await expect(foodly.getCategoryMembers(5)).resolves.toEqual(members)
  await expect(foodly.setCategoryMember(5, 2, 'editor')).resolves.toEqual(members)
  await expect(foodly.setCategoryGroup(5, 9, 'viewer')).resolves.toEqual(members)
  expect(calls()).toEqual([
    ['GET', '/api/v1/categories/5/members', null],
    ['PUT', '/api/v1/categories/5/members/2', { role: 'editor' }],
    ['PUT', '/api/v1/categories/5/groups/9', { role: 'viewer' }],
  ])
})

it('ends shares and leaves (#877)', async () => {
  const calls = answer(() => new Response(null, { status: 204 }))
  await foodly.removeCategoryMember(5, 2)
  await foodly.removeCategoryGroup(5, 9)
  await foodly.leaveCategory(5)
  expect(calls().map(([method, url]) => `${String(method)} ${String(url)}`)).toEqual([
    'DELETE /api/v1/categories/5/members/2',
    'DELETE /api/v1/categories/5/groups/9',
    'DELETE /api/v1/categories/5/members/me',
  ])
})

it('leaving is done when the user is already out, but not when the access comes from a group (#877)', async () => {
  answer(() => jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'x' } }))
  await expect(foodly.leaveCategory(5)).resolves.toBeUndefined()
  vi.restoreAllMocks()
  answer(() => jsonResponse(409, { error: { code: 'ACCESS_VIA_GROUP', message: 'x' } }))
  await expect(foodly.leaveCategory(5)).rejects.toMatchObject({ status: 409, code: 'ACCESS_VIA_GROUP' })
})

it('hands a category over and reads who passes a recipe on (#877)', async () => {
  const access = [{ ownerId: 3, addedBy: 7, role: 'viewer', personCount: 4 }]
  const calls = answer(() => jsonResponse(200, { id: 5, categories: access }))
  await expect(foodly.transferCategory(5, 2)).resolves.toMatchObject({ id: 5 })
  await expect(foodly.recipeAccess(8)).resolves.toEqual(access)
  expect(calls()).toEqual([
    ['PUT', '/api/v1/categories/5/owner', { userId: 2 }],
    ['GET', '/api/v1/recipes/8/access', null],
  ])
})

it('still lists only the own categories until the pages show the others (#878)', async () => {
  const calls = answer(() => jsonResponse(200, { data: [], cursor: null }))
  await foodly.listCategories()
  expect(calls()[0][1]).toBe('/api/v1/categories?page=1&limit=100')
})
