import { describe, expect, it } from 'vitest'
import { foodlyExport, isFoodlyExport, toExportedRecipe } from './foodlyFormat'
import { recipe } from './testRecipes'

const now = new Date('2026-12-22T10:00:00Z')
const file = () => JSON.parse(JSON.stringify(foodlyExport([toExportedRecipe(recipe(), 1)], now))) as object

describe('toExportedRecipe', () => {
  it('leaves out whose recipe it is, who has access and what others rated', () => {
    const exported = toExportedRecipe(recipe({ owner: 24 }), 1)
    for (const key of ['owner', 'editors', 'viewers', 'myAccessSince']) expect(exported).not.toHaveProperty(key)
    expect(exported.rating).toEqual([{ user: 1, rating: 4 }])
  })

  it('writes only known fields, whatever the backend sends', () => {
    const sent = { ...recipe(), ownerEmail: 'x@example.org' }
    expect(toExportedRecipe(sent, 1)).not.toHaveProperty('ownerEmail')
  })

  it('keeps the content as it is', () => {
    const r = recipe()
    expect(toExportedRecipe(r, 1)).toMatchObject({
      name: r.name,
      tags: r.tags,
      sections: r.sections,
      notes: r.notes,
      mainImage: r.mainImage,
      images: r.images,
    })
  })
})

describe('isFoodlyExport', () => {
  it('accepts what the export writes', () => {
    const parsed = file()
    expect(isFoodlyExport(parsed)).toBe(true)
    expect(parsed).toMatchObject({ format: 'foodly-export', version: 1, exportedAt: '2026-12-22T10:00:00.000Z' })
  })

  it('still writes the free-text time as null, which older apps require (#971)', () => {
    expect((file() as { recipes: object[] }).recipes[0]).toHaveProperty('time', null)
  })

  it.each([
    ['a text', { time: 'über Nacht' }],
    ['null', { time: null }],
    ['none', {}],
  ])('reads a file whose time is %s', (_, time) => {
    const content = { ...file(), recipes: [{ ...toExportedRecipe(recipe(), 1), ...time }] }
    expect(isFoodlyExport(content)).toBe(true)
  })

  it('ignores the nutrition older files have, whatever it holds (#972)', () => {
    expect((file() as { recipes: object[] }).recipes[0]).not.toHaveProperty('nutrition')
    for (const nutrition of [{ kcal: 1, fat: 1, carbs: 1, protein: 1 }, null, { kcal: 'viel' }, 'viel']) {
      const content = { ...file(), recipes: [{ ...toExportedRecipe(recipe(), 1), nutrition }] }
      expect(isFoodlyExport(content)).toBe(true)
    }
  })

  it.each([
    ['nothing', null],
    ['an array', []],
    ['another format', { ...file(), format: 'paprika' }],
    ['another version', { ...file(), version: 2 }],
    ['no recipes', { ...file(), recipes: undefined }],
    ['a recipe without a name', { ...file(), recipes: [{ ...toExportedRecipe(recipe(), 1), name: null }] }],
    ['a broken section', { ...file(), recipes: [{ ...toExportedRecipe(recipe(), 1), sections: [{ id: 1 }] }] }],
  ])('rejects %s', (_, value) => {
    expect(isFoodlyExport(value)).toBe(false)
  })
})
