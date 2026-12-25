import { afterEach, describe, expect, it } from 'vitest'
import { mockData, mockRequest } from './index'
import { ApiError } from '../api/http'
import type { CreateRecipe, Recipe, Tag } from '../api/protocol'

const input = (tags: string[]): CreateRecipe => ({
  name: 'Mit Tags',
  tags,
  source: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: null,
  sizeText: null,
  sizeNote: null,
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

    expect(created.tags).toEqual(['Meal prep'])
    expect((await listTags()).find((t) => t.id === 'Meal prep')).toEqual({
      id: 'Meal prep',
      name: 'Meal prep',
      icon: null,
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

    expect(created.tags).toEqual(['Vegan', 'Meal prep'])
    expect(updated.tags).toEqual(['Meal prep', 'Vegan'])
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

const searchTags = async (q: string, limit?: number) =>
  (await mockRequest('tags.search', { q, ...(limit === undefined ? {} : { limit }) })) as Tag[]

describe('mock tag search and global counts (#694, #714)', () => {
  it('creates a new tag in its canonical spelling', async () => {
    const created = (await mockRequest('recipes.create', { input: input(['LOW CARB']) })) as Recipe
    expect(created.tags).toEqual(['Low carb'])
  })

  it("leaves tags only on other people's private recipes out of the list, with global numbers", async () => {
    const listed = await listTags()
    expect(listed.some((t) => t.id === 'Pastagericht')).toBe(false)
    expect((await searchTags('pastagericht'))[0]).toMatchObject({ id: 'Pastagericht', recipeCount: 3, ownCount: 0 })
  })

  it('lists such a tag once a visible recipe carries it', async () => {
    const created = (await mockRequest('recipes.create', { input: input(['pastagericht']) })) as Recipe
    expect(created.tags).toEqual(['Pastagericht'])
    expect((await listTags()).find((t) => t.id === 'Pastagericht')).toMatchObject({ recipeCount: 4, ownCount: 1 })
  })

  it('searches all tags, prefix matches first, capped by limit', async () => {
    expect((await searchTags('pas')).map((t) => t.id)).toEqual(['Pastagericht'])
    const hits = await searchTags('isch')
    expect(hits.length).toBeGreaterThan(1)
    expect(hits.every((t) => t.id.toLowerCase().includes('isch'))).toBe(true)
    expect((await searchTags('isch', 2)).map((t) => t.id)).toEqual(hits.slice(0, 2).map((t) => t.id))
    expect(
      (await searchTags('veg'))
        .map((t) => t.id)
        .slice(0, 3)
        .sort(),
    ).toEqual(['Vegan', 'Vegan~fluent:1f331', 'Vegetarisch~lucide:carrot'])
    // Schnell starts with „sch“, Italienisch only contains it.
    const sch = (await searchTags('sch')).map((t) => t.id)
    expect(sch.indexOf('Schnell~lucide:zap')).toBeLessThan(sch.indexOf('Italienisch'))
  })

  it('finds no unused tag without an icon, and rejects a limit over 50', async () => {
    expect(await searchTags('Springform')).toEqual([])
    const error = await searchTags('a', 51).catch((e: unknown) => e)
    expect((error as ApiError).status).toBe(422)
  })
})

describe('mock tag variants (#765)', () => {
  it('searches on the name only and finds every variant of it', async () => {
    const vegan = (await searchTags('vegan')).map((t) => t.id).sort()
    expect(vegan).toEqual(['Vegan', 'Vegan~fluent:1f331', 'Vegan~lucide:leaf'])
    expect(await searchTags('fluent')).toEqual([])
    expect(await searchTags('1f331')).toEqual([])
  })

  it('brings name, icon and the count of each variant (#771)', async () => {
    const veg = await searchTags('veg')
    expect(veg.find((t) => t.id === 'Vegan')).toMatchObject({ name: 'Vegan', icon: null, recipeCount: 12 })
    expect(veg.find((t) => t.id === 'Vegan~fluent:1f331')).toMatchObject({
      name: 'Vegan',
      icon: 'fluent:1f331',
      recipeCount: 42,
    })
  })

  it('keeps a variant on save, matched case-insensitively, and creates a new one with its ref', async () => {
    const created = (await mockRequest('recipes.create', {
      input: input(['vegan~fluent:1f331', '#salat~lucide:salad']),
    })) as Recipe
    expect(created.tags).toEqual(['Vegan~fluent:1f331', 'Salat~lucide:salad'])
  })

  it('takes an old operator symbol as the name alone, like the backend since #969', async () => {
    const hash = 'ab'.repeat(32)
    const created = (await mockRequest('recipes.create', { input: input([`Neu~svg:${hash}`]) })) as Recipe
    expect(created.tags).toEqual(['Neu'])
  })

  it.each(['Neu~svg:abc', 'Neu~FLUENT:1f331', 'Neu~b'])('creates no variant %s (422)', async (id) => {
    const error = await mockRequest('recipes.create', { input: input([id]) }).catch((e: unknown) => e)
    expect((error as ApiError).status).toBe(422)
  })
})
