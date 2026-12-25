import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockData, mockRequest, CURRENT_USER_ID } from './index'
import { toCreateRecipe, toDraft } from '../editor/draft'
import type { CreateRecipe, ImageRef, Recipe } from '../api/protocol'

const input: CreateRecipe = {
  name: 'Testrezept',
  tags: [],
  source: null,
  time: null,
  workMinutes: 10,
  overallMinutes: 20,
  sizeNumber: 2,
  sizeText: '{Portionen}',
  sizeNote: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [{ name: null, ingredients: [], steps: ['Umrühren.'] }],
}

describe('mock writes', () => {
  it('creates a recipe owned by the current user and makes it gettable', async () => {
    const created = (await mockRequest('recipes.create', { input })) as Recipe

    expect(created.id).toBeGreaterThan(0)
    expect(created.owner).toBe(CURRENT_USER_ID)
    expect(created.name).toBe('Testrezept')
    expect(created.sections[0].steps).toEqual(['Umrühren.'])

    const fetched = (await mockRequest('recipes.get', { id: created.id })) as Recipe
    expect(fetched.name).toBe('Testrezept')
  })

  it('updates in place and keeps the id', async () => {
    const created = (await mockRequest('recipes.create', { input })) as Recipe

    const updated = (await mockRequest('recipes.update', {
      id: created.id,
      input: { ...input, name: 'Umbenannt' },
    })) as Recipe

    expect(updated.id).toBe(created.id)
    expect(updated.name).toBe('Umbenannt')
    expect(mockData.recipes.filter((r) => r.id === created.id)).toHaveLength(1)
  })

  it('keeps imported nutrition across an update (the editor does not send it)', async () => {
    const created = (await mockRequest('recipes.create', { input })) as Recipe
    const stored = mockData.recipes.find((r) => r.id === created.id)!
    stored.nutrition = { kcal: 100, fat: 1, carbs: 2, protein: 3 }

    const updated = (await mockRequest('recipes.update', { id: created.id, input })) as Recipe

    expect(updated.nutrition).toEqual({ kcal: 100, fat: 1, carbs: 2, protein: 3 })
  })

  it('rejects an update of an unknown recipe', async () => {
    await expect(mockRequest('recipes.update', { id: 9999, input })).rejects.toThrow(/not found/)
  })

  it('uploads an image and returns a fresh id', async () => {
    const first = (await mockRequest('images.upload')) as { id: number }
    const second = (await mockRequest('images.upload')) as { id: number }
    expect(second.id).toBeGreaterThan(first.id)
  })

  it('expands image ids from upload into the refs the upload returned', async () => {
    const main = (await mockRequest('images.upload')) as ImageRef
    const extra = (await mockRequest('images.upload')) as ImageRef

    const created = (await mockRequest('recipes.create', {
      input: { ...input, mainImage: main.id, images: [extra.id] },
    })) as Recipe

    expect(created.mainImage).toEqual(main)
    expect(created.images).toEqual([extra])
  })

  it('preserves editors/viewers/rating across a full-replace update', async () => {
    const created = (await mockRequest('recipes.create', { input })) as Recipe

    // CreateRecipe has no editors/viewers/rating fields, so an update has to
    // carry them over from the stored recipe rather than get them from input.
    const stored = mockData.recipes.find((r) => r.id === created.id)!
    stored.editors = [2]
    stored.viewers = [3]
    stored.rating = [{ user: 4, rating: 5 }]

    const updated = (await mockRequest('recipes.update', {
      id: created.id,
      input: { ...input, name: 'Umbenannt' },
    })) as Recipe

    expect(updated.editors).toEqual([2])
    expect(updated.viewers).toEqual([3])
    expect(updated.rating).toEqual([{ user: 4, rating: 5 }])
  })

  it('resolves catalog ingredients and preserves free-text lines', async () => {
    const withIngredients: CreateRecipe = {
      ...input,
      sections: [
        {
          name: null,
          steps: [],
          ingredients: [
            { ingredient: 1, text: null, amount: null, amountPrefix: null, displayName: null, unit: null },
            {
              ingredient: null,
              text: 'etwas Freitext',
              amount: null,
              amountPrefix: null,
              displayName: null,
              unit: null,
            },
          ],
        },
      ],
    }

    const created = (await mockRequest('recipes.create', { input: withIngredients })) as Recipe

    const [resolved, freeText] = created.sections[0].ingredients
    expect(resolved.ingredient).toEqual({ id: 1, name: 'Spaghetti' })
    expect(freeText.ingredient).toBeNull()
    expect(freeText.text).toBe('etwas Freitext')
  })

  it('keeps an alias as the shown name in the catalog spelling, refuses anything else (#608)', async () => {
    const create = (displayName: string, ingredient: number) =>
      mockRequest('recipes.create', {
        input: {
          ...input,
          sections: [
            {
              name: null,
              steps: [],
              ingredients: [{ ingredient, text: null, amount: null, amountPrefix: null, unit: null, displayName }],
            },
          ],
        },
      }) as Promise<Recipe>
    const flour = mockData.ingredients.find((i) => i.name === 'Mehl (Type 405)')!.id
    expect((await create('mEHL', flour)).sections[0].ingredients[0].displayName).toBe('Mehl')
    expect((await create('Mehl (Type 405)', flour)).sections[0].ingredients[0].displayName).toBeNull()
    await expect(create('Zucker', flour)).rejects.toMatchObject({ status: 422, code: 'INVALID_DISPLAY_NAME' })
  })

  it('deletes a recipe and drops it from its categories', async () => {
    const created = (await mockRequest('recipes.create', { input })) as Recipe
    const category = mockData.categories[0]
    category.recipes.push(created.id)

    await expect(mockRequest('recipes.delete', { id: created.id })).resolves.toBeUndefined()

    await expect(mockRequest('recipes.get', { id: created.id })).rejects.toThrow('not found')
    expect(mockData.recipes.some((r) => r.id === created.id)).toBe(false)
    expect(mockData.categories[0].recipes).not.toContain(created.id)
  })

  it('throws when deleting an unknown recipe', async () => {
    await expect(mockRequest('recipes.delete', { id: 999_999 })).rejects.toThrow('recipe 999999 not found')
  })
})

describe('mock seed data', () => {
  // recipes.json holds bare ids and is cast unchecked, so guard the expansion to refs here.
  it('serves images as ImageRefs', () => {
    const withImage = mockData.recipes.find((r) => r.mainImage?.id === 1)!

    expect(withImage.mainImage).toEqual({ id: 1, hash: 'mock-1', name: 'Fertiger Teller' })
    for (const r of mockData.recipes) {
      for (const image of [r.mainImage, ...r.images]) if (image !== null) expect(typeof image).toBe('object')
    }
  })
})

describe('mock write timestamps', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stamps a created recipe with now, in the backend format', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-13T09:30:15.123Z'))

    const created = (await mockRequest('recipes.create', { input })) as Recipe

    expect(created.createdAt).toBe('2026-11-13T09:30:15.123+00:00')
    expect(created.updatedAt).toBe('2026-11-13T09:30:15.123+00:00')
    expect(created.myAccessSince).toBe('2026-11-13T09:30:15.123+00:00')
  })

  it('keeps createdAt and myAccessSince on update and bumps updatedAt', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-13T09:00:00Z'))
    const created = (await mockRequest('recipes.create', { input })) as Recipe

    vi.setSystemTime(new Date('2026-11-13T10:00:00Z'))
    const updated = (await mockRequest('recipes.update', { id: created.id, input })) as Recipe

    expect(updated.createdAt).toBe('2026-11-13T09:00:00.000+00:00')
    expect(updated.myAccessSince).toBe('2026-11-13T09:00:00.000+00:00')
    expect(updated.updatedAt).toBe('2026-11-13T10:00:00.000+00:00')
  })

  it('refuses an update built on an outdated updatedAt like the backend (409 STALE_RECIPE, #558)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-13T09:00:00Z'))
    const created = (await mockRequest('recipes.create', { input })) as Recipe
    vi.setSystemTime(new Date('2026-11-13T10:00:00Z'))

    // Compared as times: the same instant in another notation passes.
    const first = (await mockRequest('recipes.update', {
      id: created.id,
      input: { ...input, name: 'eins' },
      baseUpdatedAt: '2026-11-13T09:00:00Z',
    })) as Recipe
    expect(first.name).toBe('eins')

    await expect(
      mockRequest('recipes.update', { id: created.id, input, baseUpdatedAt: created.updatedAt }),
    ).rejects.toMatchObject({ status: 409, code: 'STALE_RECIPE' })
    expect(((await mockRequest('recipes.get', { id: created.id })) as Recipe).name).toBe('eins')

    await expect(
      mockRequest('recipes.update', { id: created.id, input, baseUpdatedAt: 'kaputt' }),
    ).rejects.toMatchObject({ status: 400 })
    // Without a base: last write wins.
    expect(((await mockRequest('recipes.update', { id: created.id, input })) as Recipe).name).toBe('Testrezept')
  })

  it('a copy keeps the decimal size and its note (#635)', async () => {
    const size = { sizeNumber: 2.5, sizeNote: '1 Auflaufform (30×20 cm)' }
    const original = { ...mockData.recipes[0], ...size }
    const input = toCreateRecipe(toDraft(original))
    expect(await mockRequest('recipes.copy', { id: original.id, input })).toMatchObject(size)
  })

  it('stamps a copy as new instead of inheriting the original timestamps', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-13T11:00:00Z'))
    const original = mockData.recipes.find((r) => r.owner !== CURRENT_USER_ID)
    if (!original) throw new Error('fixture has no foreign recipe')

    const copy = (await mockRequest('recipes.copy', {
      id: original.id,
      input: toCreateRecipe(toDraft(original)),
    })) as Recipe

    expect(copy.createdAt).toBe('2026-11-13T11:00:00.000+00:00')
    expect(copy.updatedAt).toBe('2026-11-13T11:00:00.000+00:00')
    expect(copy.myAccessSince).toBe('2026-11-13T11:00:00.000+00:00')
  })
})
