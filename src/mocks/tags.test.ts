import { afterEach, describe, expect, it } from 'vitest'
import { mockData, mockRequest } from './index'
import { ApiError } from '../api/http'
import type { CreateRecipe, Recipe, Tag } from '../api/protocol'

const input = (tags: string[]): CreateRecipe => ({
  name: 'Mit Tags',
  tags,
  source: null,
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: null,
  sizeText: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [],
})

const seededTags = mockData.tags.map((t) => ({ ...t }))
const seededRecipes = mockData.recipes.length
afterEach(() => {
  mockData.tags.splice(0, mockData.tags.length, ...seededTags.map((t) => ({ ...t })))
  mockData.recipes.splice(seededRecipes)
})

const listTags = async (sort?: 'usage') => (await mockRequest('tags.list', sort && { sort })) as Tag[]

describe('mock free tags (#567)', () => {
  it('creates an unknown tag on save, and the catalog lists it with its use', async () => {
    const created = (await mockRequest('recipes.create', { input: input(['Meal Prep']) })) as Recipe

    expect(created.tags).toEqual(['Meal Prep'])
    expect((await listTags()).find((t) => t.id === 'Meal Prep')).toEqual({
      id: 'Meal Prep',
      svg: null,
      recipeCount: 1,
      ownCount: 1,
    })
  })

  it('normalises and matches case-insensitively, the existing spelling wins', async () => {
    const created = (await mockRequest('recipes.create', {
      input: input([' #vegan ', 'VEGAN', ' meal  prep']),
    })) as Recipe
    const updated = (await mockRequest('recipes.update', {
      id: created.id,
      input: input(['#Meal Prep', 'Vegan']),
    })) as Recipe

    expect(created.tags).toEqual(['Vegan', 'meal prep'])
    expect(updated.tags).toEqual(['meal prep', 'Vegan'])
    expect(mockData.tags.filter((t) => t.id.toLowerCase() === 'meal prep')).toHaveLength(1)
  })

  it('rejects an empty tag and a new one over 40 characters with 422, creating nothing', async () => {
    for (const tags of [
      ['ok', '  # '],
      ['ok', 'x'.repeat(41)],
    ]) {
      const error = await mockRequest('recipes.create', { input: input(tags) }).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(ApiError)
      expect((error as ApiError).status).toBe(422)
    }
    expect(mockData.tags.some((t) => t.id === 'ok')).toBe(false)
  })

  it('sorts by own use, then all use, then name with sort=usage', async () => {
    await mockRequest('recipes.create', { input: input(['Zzz', 'Aaa']) })
    await mockRequest('recipes.create', { input: input(['Zzz']) })

    const byUsage = await listTags('usage')
    const ids = byUsage.map((t) => t.id)
    const counts = byUsage.map((t) => t.ownCount ?? 0)
    expect(counts).toEqual([...counts].sort((a, b) => b - a))
    // Zzz: two own recipes, Aaa: one.
    expect(ids.indexOf('Zzz')).toBeLessThan(ids.indexOf('Aaa'))
    expect((await listTags()).map((t) => t.id)).toEqual([...ids].sort())
  })
})
