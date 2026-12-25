// Shared categories in the mock (#877), with the rules of Backend #870/#871. The seed: „Familienrezepte“ (5, Mara's, user
// 1 edits through the group „Familie“), „Läuferküche“ (6, Jonas', user 1 views), „Für Gäste“ (7, user 1's own; recipe 15
// is there only for them).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { skipMockLatency } from '../test/fastMock'
import { mockData, mockRequest } from './index'
import type { CategoryMembers, PaginatedRecipes, Recipe, RecipeSyncState, UserCategory } from '../api/protocol'

const seed = structuredClone({
  recipes: mockData.recipes,
  categories: mockData.categories,
  groups: mockData.groups,
})
beforeEach(skipMockLatency)
afterEach(() => {
  vi.restoreAllMocks()
  mockData.recipes.splice(0, mockData.recipes.length, ...structuredClone(seed.recipes))
  mockData.categories.splice(0, mockData.categories.length, ...structuredClone(seed.categories))
  mockData.groups.splice(0, mockData.groups.length, ...structuredClone(seed.groups))
})

const FAMILY = 5
const RUNNERS = 6
const GUESTS = 7
const stored = (id: number) => mockData.categories.find((c) => c.id === id)!
const storedRecipe = (id: number) => mockData.recipes.find((r) => r.id === id)!
const list = (include?: 'shared') => mockRequest('categories.list', { include }) as Promise<UserCategory[]>
const category = async (id: number) => (await list('shared')).find((c) => c.id === id)
const recipe = (id: number) => mockRequest('recipes.get', { id }) as Promise<Recipe>
const search = async (filters: object) =>
  ((await mockRequest('recipes.search', { query: { filters }, page: 1 })) as PaginatedRecipes).items.map((r) => r.id)

describe('the list', () => {
  it('has only the own ones, or with include=shared all, unsorted shared ones last', async () => {
    expect((await list()).map((c) => c.id)).toEqual([1, 2, 3, 4, GUESTS])
    expect((await list('shared')).map((c) => c.id)).toEqual([1, 2, 3, 4, GUESTS, FAMILY, RUNNERS])
  })

  it('says my role, what I added and what only I see', async () => {
    expect(await category(1)).toMatchObject({ myRole: 'owner', shared: false, privateRecipes: [] })
    expect(await category(FAMILY)).toMatchObject({ user: 2, myRole: 'editor', recipes: [15, 12], myRecipes: [12] })
    expect(await category(RUNNERS)).toMatchObject({ user: 3, myRole: 'viewer', shared: true, myRecipes: [] })
    expect(await category(GUESTS)).toMatchObject({
      myRole: 'owner',
      shared: true,
      recipes: [10, 15],
      myRecipes: [10, 15],
      privateRecipes: [15],
    })
  })
})

describe('the recipes', () => {
  it('are visible in the weaker of my role and the role of who added them', async () => {
    expect(await recipe(15)).toMatchObject({ myRole: 'editor', categoryShare: 'editor' })
    expect(await recipe(16)).toMatchObject({ myRole: 'viewer', categoryShare: 'viewer' })
    // Mara only views Jonas' recipe, so her editors do too.
    storedRecipe(16).viewers = [2]
    Object.assign(stored(FAMILY), { recipes: [16] })
    stored(RUNNERS).members = []
    expect(await recipe(16)).toMatchObject({ myRole: 'viewer' })
  })

  it('take the highest role over all ways', async () => {
    stored(RUNNERS).members = [{ userId: 1, role: 'editor', addedAt: '2026-10-04T18:30:00+00:00' }]
    storedRecipe(16).viewers = [1]
    expect((await recipe(16)).myRole).toBe('editor')
  })

  it('never travel through two categories', async () => {
    // „Für Gäste“ is shared with Jonas, but user 1 has recipe 15 only from „Familienrezepte“.
    stored(FAMILY).groups = []
    await expect(recipe(15)).rejects.toMatchObject({ status: 403 })
    expect(stored(GUESTS).recipes).toContain(15)
  })

  it('stop counting when who added them is out or lost their own access', async () => {
    const guests = stored(GUESTS)
    guests.recipes = [10, 16]
    guests.addedBy = { 16: 3 }
    stored(RUNNERS).members = []
    expect((await recipe(16)).myRole).toBe('editor')
    guests.members = []
    await expect(recipe(16)).rejects.toMatchObject({ status: 403 })
    expect((await category(GUESTS))?.recipes).toEqual([10])
  })

  it('count for the share filter and the group filter; a change raises the sync version', async () => {
    expect((await recipe(12)).categoryShare).toBe('editor')
    expect(await search({ shareStates: ['private'] })).not.toContain(12)
    expect(await search({ group: 2 })).toEqual(expect.arrayContaining([7, 12, 15]))
    expect(await search({ categories: [RUNNERS] })).toEqual([16])
    const version = async () =>
      ((await mockRequest('recipes.syncState')) as RecipeSyncState[]).find((s) => s.id === 10)!.syncVersion
    const before = await version()
    await mockRequest('categories.removeMember', { id: GUESTS, userId: 3 })
    expect(await version()).toBeGreaterThan(before)
    expect((await recipe(10)).categoryShare).toBe('viewer')
  })

  it('can’t be left one by one', async () => {
    await expect(mockRequest('recipes.leave', { id: 16 })).rejects.toMatchObject({
      status: 409,
      code: 'ACCESS_VIA_CATEGORY',
    })
  })
})

describe('who is in it', () => {
  const members = (id: number) => mockRequest('categories.members', { id }) as Promise<CategoryMembers>

  it('everyone in it reads, only the owner changes', async () => {
    expect(await members(FAMILY)).toMatchObject({ owner: 2, members: [], groups: [{ groupId: 2, name: 'Familie' }] })
    await expect(mockRequest('categories.setMember', { id: FAMILY, userId: 3, role: 'viewer' })).rejects.toMatchObject({
      status: 403,
    })
    for (const [type, extra] of [
      ['categories.update', { input: { name: 'X', color: '#000000', colorLight: null, colorDark: null } }],
      ['categories.setRecipes', { recipeIds: [] }],
      ['categories.delete', {}],
    ] as const)
      await expect(mockRequest(type, { id: RUNNERS, ...extra })).rejects.toMatchObject({ status: 403 })
    stored(FAMILY).groups = []
    await expect(members(FAMILY)).rejects.toMatchObject({ status: 404 })
  })

  it('sets one person or group at a time; a new role keeps the date', async () => {
    const before = await members(GUESTS)
    const after = (await mockRequest('categories.setMember', {
      id: GUESTS,
      userId: 2,
      role: 'editor',
    })) as CategoryMembers
    expect(after.members).toEqual([{ ...before.members[0], role: 'editor' }, before.members[1]])
    await expect(mockRequest('categories.setGroup', { id: GUESTS, groupId: 1, role: 'viewer' })).resolves.toMatchObject(
      { groups: [{ groupId: 1, name: 'WG Küche', role: 'viewer' }] },
    )
    await mockRequest('categories.removeGroup', { id: GUESTS, groupId: 1 })
    await mockRequest('categories.removeMember', { id: GUESTS, userId: 2 })
    await expect(mockRequest('categories.removeMember', { id: GUESTS, userId: 2 })).resolves.toBeUndefined()
    expect(await members(GUESTS)).toMatchObject({ members: [{ userId: 3 }], groups: [] })
  })

  it('refuses the owner, strangers and groups the owner can’t see', async () => {
    for (const userId of [1, 99])
      await expect(mockRequest('categories.setMember', { id: GUESTS, userId, role: 'viewer' })).rejects.toMatchObject({
        status: 422,
      })
    const setGroup = (role: string) => mockRequest('categories.setGroup', { id: GUESTS, groupId: 3, role })
    await expect(setGroup('viewer')).rejects.toMatchObject({ status: 422 })
    // Already in it (the owner left the group): fine as it is, but not in another role.
    stored(GUESTS).groups = [{ groupId: 3, role: 'viewer', addedAt: '2026-10-06T12:00:00+00:00' }]
    await expect(setGroup('viewer')).resolves.toBeTruthy()
    await expect(setGroup('editor')).rejects.toMatchObject({ status: 422 })
  })

  it('a deleted group is gone from the categories, too', async () => {
    stored(GUESTS).groups = [{ groupId: 1, role: 'viewer', addedAt: '2026-10-06T12:00:00+00:00' }]
    await mockRequest('groups.delete', { id: 1 })
    expect((await members(GUESTS)).groups).toEqual([])
  })
})

describe('leaving and handing over', () => {
  it('ends a direct share with its recipes; one through a group and the owner stay', async () => {
    await mockRequest('categories.leave', { id: RUNNERS })
    expect(await category(RUNNERS)).toBeUndefined()
    await expect(recipe(16)).rejects.toMatchObject({ status: 403 })
    const leave = (id: number) => mockRequest('categories.leave', { id })
    await expect(leave(RUNNERS)).rejects.toMatchObject({ status: 404 })
    await expect(leave(FAMILY)).rejects.toMatchObject({ status: 409, code: 'ACCESS_VIA_GROUP' })
    await expect(leave(GUESTS)).rejects.toMatchObject({ status: 409, code: 'CONFLICT' })
  })

  it('goes to a direct editor, the caller becomes one and keeps the place', async () => {
    const transfer = (userId: number) => mockRequest('categories.transferOwner', { id: GUESTS, userId })
    await expect(transfer(2)).rejects.toMatchObject({ status: 422 })
    const { order } = (await category(GUESTS))!
    // Recipe 15 was only the former owner's to see here, so it no longer counts.
    await expect(transfer(3)).resolves.toMatchObject({
      user: 3,
      myRole: 'editor',
      order,
      recipes: [10],
      myRecipes: [10],
    })
    await expect(transfer(2)).rejects.toMatchObject({ status: 403 })
  })
})

describe('recipes and order of a shared category', () => {
  it('setRecipes never removes what others added', async () => {
    Object.assign(stored(GUESTS), { recipes: [10, 14, 15], addedBy: { 14: 3 } })
    const saved = (await mockRequest('categories.setRecipes', { id: GUESTS, recipeIds: [15, 1] })) as UserCategory
    expect(saved).toMatchObject({ recipes: [15, 1, 14], myRecipes: [15, 1] })
    storedRecipe(5).owner = 3
    await expect(mockRequest('categories.setRecipes', { id: GUESTS, recipeIds: [5] })).rejects.toMatchObject({
      status: 422,
    })
  })

  it('one recipe at a time: the owner every one, an editor their own (#885)', async () => {
    const add = (id: number, recipeId: number) => mockRequest('categories.addRecipe', { id, recipeId })
    const remove = (id: number, recipeId: number) => mockRequest('categories.removeRecipe', { id, recipeId })
    await expect(add(FAMILY, 1)).resolves.toMatchObject({ recipes: [15, 12, 1], myRecipes: [12, 1] })
    await expect(add(FAMILY, 15)).resolves.toMatchObject({ myRecipes: [12, 1] })
    await remove(FAMILY, 1)
    await remove(FAMILY, 1)
    expect(await category(FAMILY)).toMatchObject({ recipes: [15, 12] })
    await expect(remove(FAMILY, 15)).rejects.toMatchObject({ status: 403 })
    await expect(add(FAMILY, 16)).rejects.toMatchObject({ status: 422, code: 'RECIPE_NOT_SHAREABLE' })
    for (const write of [add, remove]) {
      await expect(write(RUNNERS, 16)).rejects.toMatchObject({ status: 403 })
      await expect(write(99, 1)).rejects.toMatchObject({ status: 404 })
    }
    Object.assign(stored(GUESTS), { recipes: [10, 14], addedBy: { 14: 3 } })
    await remove(GUESTS, 14)
    // The owner may add what they only see through a category; it stays theirs.
    await expect(add(GUESTS, 16)).resolves.toMatchObject({ recipes: [10, 16], privateRecipes: [16] })
  })

  it('an own recipe that is no longer visible stays in the category, for its owner only', async () => {
    storedRecipe(10).owner = 3
    expect(await category(GUESTS)).toMatchObject({ recipes: [10, 15], privateRecipes: [10, 15] })
  })

  it('sorts own and shared ones for me only', async () => {
    await mockRequest('categories.reorder', { categoryIds: [RUNNERS, 4, GUESTS, FAMILY, 3, 2, 1] })
    expect((await list('shared')).map((c) => c.id)).toEqual([RUNNERS, 4, GUESTS, FAMILY, 3, 2, 1])
    expect(stored(RUNNERS).order).toBe(0)
    expect(stored(FAMILY).order).toBe(0)
  })
})

describe('recipes.access', () => {
  it('tells owner and editors which shares are behind it, without the category', async () => {
    expect(await mockRequest('recipes.access', { id: 12 })).toEqual([
      { ownerId: 2, addedBy: 1, role: 'editor', personCount: 2 },
    ])
    expect(await mockRequest('recipes.access', { id: 10 })).toEqual([
      { ownerId: 1, addedBy: 1, role: 'editor', personCount: 3 },
    ])
    expect(await mockRequest('recipes.access', { id: 1 })).toEqual([])
    await expect(mockRequest('recipes.access', { id: 16 })).rejects.toMatchObject({ status: 403 })
    await expect(mockRequest('recipes.access', { id: 999 })).rejects.toMatchObject({ status: 404 })
  })
})
