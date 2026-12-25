// The mock's self-removal (#544), with the backend's rules: members leave a group, editors and viewers a recipe; the
// owner gets 409, anyone else 404.
import { afterEach, describe, expect, it } from 'vitest'
import { mockData, mockRequest } from './index'
import type { ApiError } from '../api/http'
import type { Group, PaginatedRecipes, UserCategory } from '../api/protocol'

const groups = structuredClone(mockData.groups)
const recipes = structuredClone(mockData.recipes)
const categories = structuredClone(mockData.categories)
afterEach(() => {
  mockData.groups.splice(0, mockData.groups.length, ...structuredClone(groups))
  mockData.recipes.splice(0, mockData.recipes.length, ...structuredClone(recipes))
  mockData.categories.splice(0, mockData.categories.length, ...structuredClone(categories))
})

const status = (p: Promise<unknown>) =>
  p.then(
    () => 204,
    (e: ApiError) => e.status,
  )

describe('mock groups.leave', () => {
  it('lets a member leave: the group is gone from the list and the page', async () => {
    // Group 2 belongs to Mara, user 1 is a member.
    expect(await status(mockRequest('groups.leave', { id: 2 }))).toBe(204)
    const list = (await mockRequest('groups.list')) as Group[]
    expect(list.map((g) => g.id)).toEqual([1])
    expect(await mockRequest('groups.get', { id: 2 })).toBeNull()
    expect(mockData.groups.find((g) => g.id === 2)?.members).toEqual([])
  })

  it('answers 409 to the owner and 404 to strangers, unknown groups and a second leave', async () => {
    expect(await status(mockRequest('groups.leave', { id: 1 }))).toBe(409)
    expect(await status(mockRequest('groups.leave', { id: 3 }))).toBe(404)
    expect(await status(mockRequest('groups.leave', { id: 999 }))).toBe(404)
    await mockRequest('groups.leave', { id: 2 })
    expect(await status(mockRequest('groups.leave', { id: 2 }))).toBe(404)
  })
})

describe('mock recipes.leave', () => {
  const searchIds = async () =>
    ((await mockRequest('recipes.search', { query: {}, page: 1 })) as PaginatedRecipes).items.map((r) => r.id)

  it.each([
    ['viewer', 3],
    ['editor', 11],
  ])('lets a %s leave: the recipe is gone from the search, not from the own categories', async (_role, id) => {
    expect(await searchIds()).toContain(id)
    expect(await status(mockRequest('recipes.leave', { id }))).toBe(204)
    expect(await searchIds()).not.toContain(id)
    // Like the backend, the own categories keep it (#885).
    const categories = (await mockRequest('categories.list')) as UserCategory[]
    const holding = categories.filter((c) => c.recipes.includes(id))
    expect(holding.length).toBeGreaterThan(0)
    expect(holding.every((c) => c.privateRecipes?.includes(id))).toBe(true)
  })

  it('answers 409 to the owner and 404 to unknown recipes and a second leave', async () => {
    expect(await status(mockRequest('recipes.leave', { id: 1 }))).toBe(409)
    expect(await status(mockRequest('recipes.leave', { id: 999_999 }))).toBe(404)
    await mockRequest('recipes.leave', { id: 3 })
    expect(await status(mockRequest('recipes.leave', { id: 3 }))).toBe(404)
  })
})
