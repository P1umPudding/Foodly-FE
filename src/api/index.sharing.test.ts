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

it('the public link methods use their routes (#516)', async () => {
  const link = { id: 7, token: 't', createdAt: '', createdBy: 1, expiresAt: null }
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation((_url, init) =>
      Promise.resolve(
        init?.method === 'DELETE'
          ? new Response(null, { status: 204 })
          : jsonResponse(200, init?.method === 'POST' ? link : { data: [link], cursor: null }),
      ),
    )
  await expect(foodly.listPublicLinks(5)).resolves.toEqual([link])
  await expect(foodly.createPublicLink(5, null)).resolves.toEqual(link)
  await foodly.deletePublicLink(5, 7)
  expect(callsOf(fetchSpy)).toEqual([
    { url: '/api/v1/recipes/5/public-links', method: 'GET', body: null },
    { url: '/api/v1/recipes/5/public-links', method: 'POST', body: { expiresAt: null } },
    { url: '/api/v1/recipes/5/public-links/7', method: 'DELETE', body: null },
  ])
})

it('publicRecipe sends no bearer and never refreshes, whatever the answer (#516)', async () => {
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() => Promise.resolve(jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'x' } })))
  await expect(foodly.publicRecipe('a/b')).rejects.toMatchObject({ status: 401 })
  expect(fetchSpy).toHaveBeenCalledExactlyOnceWith('/api/v1/public/recipes/a%2Fb', {})
})

it('the public category and its recipes go without a bearer, too (#881)', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(jsonResponse(200, {})))
  await foodly.publicCategory('a/b')
  await foodly.publicCategoryRecipe('a/b', 7)
  expect(fetchSpy.mock.calls).toEqual([
    ['/api/v1/public/categories/a%2Fb', {}],
    ['/api/v1/public/categories/a%2Fb/recipes/7', {}],
  ])
})

it('invites: the preview goes without a bearer, accepting with one (#873)', async () => {
  const accepted = { kind: 'recipe', id: 5, role: 'viewer', changed: true }
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(jsonResponse(200, accepted)))
  await foodly.invites.preview('a/b')
  expect(fetchSpy).toHaveBeenCalledExactlyOnceWith('/api/v1/public/invites/a%2Fb', {})
  fetchSpy.mockClear()
  await expect(foodly.invites.accept('a/b')).resolves.toEqual(accepted)
  expect(callsOf(fetchSpy)).toEqual([{ url: '/api/v1/invites/a%2Fb/accept', method: 'POST', body: null }])
})

it('the invites of a recipe use their routes (#874)', async () => {
  const target = { kind: 'recipe' as const, id: 5 }
  const input = { role: 'viewer' as const, expiresAt: null, maxUses: 3 }
  const invite = { ...input, id: 7, token: 't', createdAt: '', createdBy: 1, uses: 0 }
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation((_url, init) =>
      Promise.resolve(
        init?.method === 'DELETE'
          ? new Response(null, { status: 204 })
          : jsonResponse(200, init?.method === 'POST' ? invite : { data: [invite], cursor: null }),
      ),
    )
  await expect(foodly.invites.list(target)).resolves.toEqual([invite])
  await expect(foodly.invites.create(target, input)).resolves.toEqual(invite)
  await foodly.invites.revoke(target, 7)
  expect(callsOf(fetchSpy)).toEqual([
    { url: '/api/v1/recipes/5/invites', method: 'GET', body: null },
    { url: '/api/v1/recipes/5/invites', method: 'POST', body: input },
    { url: '/api/v1/recipes/5/invites/7', method: 'DELETE', body: null },
  ])
})

it('copyFromPublicLink posts the token (#876)', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, { id: 42 }))
  await expect(foodly.copyFromPublicLink({ recipeToken: 't' })).resolves.toEqual({ id: 42 })
  expect(callsOf(fetchSpy)).toEqual([
    { url: '/api/v1/recipes/from-public-link', method: 'POST', body: { recipeToken: 't' } },
  ])
  fetchSpy.mockResolvedValue(jsonResponse(200, { id: 43 }))
  await foodly.copyFromPublicLink({ categoryToken: 'c', recipeId: 7 })
  expect(callsOf(fetchSpy)[1].body).toEqual({ categoryToken: 'c', recipeId: 7 })
})

it('links of a category use its own routes (#882)', async () => {
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation((_url, init) =>
      Promise.resolve(
        init?.method === 'DELETE' ? new Response(null, { status: 204 }) : jsonResponse(200, { data: [] }),
      ),
    )
  const target = { kind: 'category' as const, id: 5 }
  const input = { role: 'viewer' as const, expiresAt: null, maxUses: null }
  await foodly.listCategoryPublicLinks(5)
  await foodly.createCategoryPublicLink(5, null)
  await foodly.deleteCategoryPublicLink(5, 7)
  await foodly.invites.list(target)
  await foodly.invites.create(target, input)
  await foodly.invites.revoke(target, 7)
  expect(callsOf(fetchSpy)).toEqual([
    { url: '/api/v1/categories/5/public-links', method: 'GET', body: null },
    { url: '/api/v1/categories/5/public-links', method: 'POST', body: { expiresAt: null } },
    { url: '/api/v1/categories/5/public-links/7', method: 'DELETE', body: null },
    { url: '/api/v1/categories/5/invites', method: 'GET', body: null },
    { url: '/api/v1/categories/5/invites', method: 'POST', body: input },
    { url: '/api/v1/categories/5/invites/7', method: 'DELETE', body: null },
  ])
})
