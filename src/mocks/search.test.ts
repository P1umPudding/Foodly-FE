import { describe, expect, it } from 'vitest'
import { mockRequest, mockData } from './index'
import { toCreateRecipe, toDraft } from '../editor/draft'
import type { PaginatedRecipes, Recipe } from '../api/protocol'

describe('mock recipes.search', () => {
  it('returns a page and a copy handler that takes the draft as sent', async () => {
    const page = (await mockRequest('recipes.search', {
      query: { sort: { field: 'name', order: 'asc' } },
      page: 1,
    })) as PaginatedRecipes
    expect(Array.isArray(page.items)).toBe(true)
    expect(page.items.length).toBeGreaterThan(0)

    const original = mockData.recipes.find((r) => r.mainImage !== null)
    if (!original) throw new Error('fixture has no recipe with an image')
    const copy = (await mockRequest('recipes.copy', {
      id: original.id,
      input: toCreateRecipe(toDraft(original)),
    })) as Recipe
    expect(copy.id).not.toBe(original.id)
    expect(copy.name).toBe(original.name)
    expect(copy.owner).toBe(1)
    expect(copy.editors).toEqual([])
    expect(copy.viewers).toEqual([])
    expect(copy.mainImage).toEqual(original.mainImage)
    expect(copy.images).toEqual(original.images)
  })

  it('leaves the categories to the caller', async () => {
    const category = mockData.categories.find((c) => c.recipes.length > 0)
    if (!category) throw new Error('fixture has no non-empty category')
    const original = mockData.recipes.find((r) => r.id === category.recipes[0])
    if (!original) throw new Error('fixture category holds an unknown recipe')

    const copy = (await mockRequest('recipes.copy', {
      id: original.id,
      input: toCreateRecipe(toDraft(original)),
    })) as Recipe

    expect(mockData.categories.some((c) => c.recipes.includes(copy.id))).toBe(false)
  })

  it('refuses a copy of an unknown recipe', async () => {
    await expect(
      mockRequest('recipes.copy', { id: 999_999, input: toCreateRecipe(toDraft(mockData.recipes[0])) }),
    ).rejects.toThrow('not found')
  })

  it('narrows to the recipes of the requested category', async () => {
    const category = mockData.categories.find((c) => c.recipes.length > 0)
    if (!category) throw new Error('fixture has no non-empty category')

    const page = (await mockRequest('recipes.search', {
      query: { sort: { field: 'name', order: 'asc' }, filters: { categories: [category.id] } },
      page: 1,
    })) as PaginatedRecipes

    expect(page.items.map((r) => r.id).sort()).toEqual([...category.recipes].sort())
  })

  it('finds nothing for an unknown category', async () => {
    const page = (await mockRequest('recipes.search', {
      query: { filters: { categories: [999] } },
      page: 1,
    })) as PaginatedRecipes

    expect(page.items).toEqual([])
  })
})
