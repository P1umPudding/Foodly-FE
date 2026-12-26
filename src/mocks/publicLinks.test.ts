import { describe, expect, it } from 'vitest'
import { mockData, mockRequest } from './index'
import {
  MAX_PUBLIC_LINKS,
  MOCK_EXPIRED_CATEGORY_TOKEN,
  MOCK_EXPIRED_TOKEN,
  MOCK_PUBLIC_CATEGORY_TOKEN,
  MOCK_PUBLIC_TOKEN,
} from './publicLinks'
import type { PaginatedRecipes, PublicCategory, PublicLink, PublicRecipe, Recipe, UserCategory } from '../api/protocol'

const create = (id: number, expiresAt: string | null = null) =>
  mockRequest('publicLinks.create', { id, expiresAt }) as Promise<PublicLink>
const list = (id: number) => mockRequest('publicLinks.list', { id }) as Promise<PublicLink[]>
const read = (token: string) => mockRequest('publicLinks.read', { token }) as Promise<PublicRecipe>
const own = mockData.recipes.filter((r) => r.owner === 1 && r.id !== 1)

describe('mock public links (#516)', () => {
  it('reads the fixtures: a recipe without ids of people, an expired link, an unknown one', async () => {
    const recipe = await read(MOCK_PUBLIC_TOKEN)
    expect(recipe.name).toBe(mockData.recipes.find((r) => r.id === 1)?.name)
    for (const key of ['id', 'owner', 'editors', 'viewers', 'rating', 'myRole']) expect(recipe).not.toHaveProperty(key)
    await expect(read(MOCK_EXPIRED_TOKEN)).rejects.toMatchObject({ status: 410, code: 'LINK_GONE' })
    await expect(read('nope')).rejects.toMatchObject({ status: 404 })
  })

  it('names the plural of every catalog ingredient (#896), only in the public answer', async () => {
    const refs = (await read(MOCK_PUBLIC_TOKEN)).sections.flatMap((s) => s.ingredients.map((l) => l.ingredient))
    expect(refs).toContainEqual({ id: 4, name: 'Zwiebel', plural: 'Zwiebeln', weightPlural: true })
    expect(refs).toContainEqual({ id: 6, name: 'Olivenöl', plural: null, weightPlural: null })
    const stored = mockData.recipes.find((r) => r.id === 1)!.sections.flatMap((s) => s.ingredients)
    expect(stored.find((l) => l.ingredient?.id === 4)?.ingredient).toEqual({ id: 4, name: 'Zwiebel' })
  })

  it('creates, lists newest first and revokes', async () => {
    const { id } = own[0]
    const first = await create(id)
    const second = await create(id, new Date(Date.now() + 60_000).toISOString())
    expect((await list(id)).map((l) => l.id)).toEqual([second.id, first.id])
    await mockRequest('publicLinks.delete', { id, linkId: first.id })
    expect((await list(id)).map((l) => l.id)).toEqual([second.id])
    await expect(read(first.token)).rejects.toMatchObject({ status: 410 })
    await expect(create(id, '2020-01-01T00:00:00Z')).rejects.toMatchObject({ status: 400 })
  })

  it('copies into the own recipes (#876), without a reload and only while the link works', async () => {
    const copy = (await mockRequest('recipes.copyFromPublicLink', { recipeToken: MOCK_PUBLIC_TOKEN })) as Recipe
    const source = mockData.recipes.find((r) => r.id === 1)!
    const withoutIds = (r: Recipe) =>
      r.sections.map(({ id: _, ...s }) => ({ ...s, ingredients: s.ingredients.map(({ id: _id, ...line }) => line) }))
    expect(withoutIds(copy)).toEqual(withoutIds(source))
    expect(copy.sections[0].id).not.toBe(source.sections[0].id)
    expect(copy).toMatchObject({ name: source.name, owner: 1, editors: [], myRole: 'owner' })
    expect(copy.id).not.toBe(1)
    expect(copy).not.toHaveProperty('author')
    const found = (await mockRequest('recipes.search', { query: {}, page: 1 })) as PaginatedRecipes
    expect(found.items.map((r) => r.id)).toContain(copy.id)
    await expect(mockRequest('recipes.copyFromPublicLink', { recipeToken: MOCK_EXPIRED_TOKEN })).rejects.toMatchObject({
      status: 410,
    })
  })

  it('reads a category (#881): only recipes whose adder may share them publicly, in order', async () => {
    const readCategory = (token: string) =>
      mockRequest('publicLinks.readCategory', { token }) as Promise<PublicCategory>
    const readRecipe = (id: number) =>
      mockRequest('publicLinks.readCategoryRecipe', { token: MOCK_PUBLIC_CATEGORY_TOKEN, id }) as Promise<PublicRecipe>
    const stored = mockData.categories.find((c) => c.id === 8)!
    const before = stored.recipes
    // Recipe 15 belongs to user 2 and is not user 3's to share.
    stored.recipes = [15, ...before]
    try {
      const category = await readCategory(MOCK_PUBLIC_CATEGORY_TOKEN)
      expect(category.recipes.map((r) => r.id)).toEqual(before)
      expect(category).not.toHaveProperty('id')
      expect(category.recipes[0]).not.toHaveProperty('owner')
      await expect(readRecipe(15)).rejects.toMatchObject({ status: 404 })
    } finally {
      stored.recipes = before
    }
    expect((await readRecipe(before[0])).name).toBe(mockData.recipes.find((r) => r.id === before[0])?.name)
    await expect(readCategory(MOCK_EXPIRED_CATEGORY_TOKEN)).rejects.toMatchObject({ status: 410 })
    await expect(readCategory('nope')).rejects.toMatchObject({ status: 404 })
    const source = { categoryToken: MOCK_PUBLIC_CATEGORY_TOKEN, recipeId: before[0] }
    const copy = (await mockRequest('recipes.copyFromPublicLink', source)) as Recipe
    expect(copy).toMatchObject({ owner: 1, myRole: 'owner' })
  })

  it('manages the links of an own category (#882) and marks it', async () => {
    const link = (type: string, id: number, more = {}) =>
      mockRequest(`publicLinks.${type}`, { kind: 'category', id, ...more })
    const marked = async () =>
      ((await mockRequest('categories.list', {})) as UserCategory[]).find((c) => c.id === 7)?.hasPublicLink
    expect(await marked()).toBe(false)
    const made = (await link('create', 7, { expiresAt: null })) as PublicLink
    expect(await marked()).toBe(true)
    expect(await link('list', 7)).toEqual([made])
    // The recipe with the same id has none of it.
    expect(((await mockRequest('publicLinks.list', { id: 1 })) as PublicLink[]).map((l) => l.id)).not.toContain(made.id)
    await expect(read(made.token)).rejects.toMatchObject({ status: 404 })
    await link('delete', 7, { linkId: made.id })
    expect(await marked()).toBe(false)
    // Editor of category 5, a stranger to category 8.
    await expect(link('list', 5)).rejects.toMatchObject({ status: 403 })
    await expect(link('list', 8)).rejects.toMatchObject({ status: 404 })
  })

  it('stops at the limit and refuses viewers', async () => {
    const { id } = own[1]
    for (let i = 0; i < MAX_PUBLIC_LINKS; i++) await create(id)
    await expect(create(id)).rejects.toMatchObject({ status: 409 })
    // Recipe 7 is shared with user 1 for viewing only, through a group.
    await expect(list(7)).rejects.toMatchObject({ status: 403 })
  }, 20_000)
})
