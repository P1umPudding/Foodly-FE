import { describe, expect, it } from 'vitest'
import { ApiError, NetworkError } from '../http'
import type { CreateRecipe } from '../protocol'
import { describeOp, isConflictError, recipeText } from './conflicts'

const input: CreateRecipe = {
  name: 'Linsensuppe',
  tags: [],
  source: null,
  time: null,
  workMinutes: 15,
  overallMinutes: 40,
  sizeNumber: 4,
  sizeText: 'Teller',
  sizeNote: null,
  notes: ['Mit Zitrone servieren'],
  mainImage: null,
  images: [],
  sections: [
    {
      name: null,
      ingredients: [
        { ingredient: 7, text: null, amount: '200', amountPrefix: null, displayName: null, unit: 'g' },
        { ingredient: null, text: 'eine Prise Salz', amount: null, amountPrefix: null, displayName: null, unit: null },
      ],
      steps: ['Linsen waschen', 'Kochen'],
    },
  ],
}
const ingredientName = (id: number) => (id === 7 ? 'rote Linsen' : undefined)

describe('isConflictError', () => {
  it.each([400, 403, 404, 409, 422])('%i is a conflict', (status) => {
    expect(isConflictError(new ApiError('x', status))).toBe(true)
  })

  it.each([401, 408, 429, 500, 503])('%i keeps the edit waiting', (status) => {
    expect(isConflictError(new ApiError('x', status))).toBe(false)
  })

  it('a network error or a plain error is no conflict', () => {
    expect(isConflictError(new NetworkError(new TypeError('fetch')))).toBe(false)
    expect(isConflictError(new Error('x'))).toBe(false)
  })
})

describe('recipeText', () => {
  it('names an ingredient as it was entered (#608)', () => {
    const [section] = input.sections
    const ingredients = [{ ...section.ingredients[0], displayName: 'Berglinsen' }]
    expect(recipeText({ ...input, sections: [{ ...section, ingredients }] }, { ingredientName })).toContain(
      '- 200 g Berglinsen',
    )
  })

  it('names a decimal size and what it fits (#635)', () => {
    expect(
      recipeText({ ...input, sizeNumber: 2.5, sizeNote: '1 Auflaufform (30×20 cm)' }, { ingredientName }),
    ).toContain('Portionen: 2,5 Teller · 1 Auflaufform (30×20 cm)')
  })

  it('writes the recipe as plain text', () => {
    const text = recipeText(input, { ingredientName })
    expect(text).toContain('Linsensuppe')
    expect(text).toContain('Portionen: 4 Teller')
    expect(text).toContain('Arbeitszeit 15 min, Gesamtzeit 40 min')
    expect(text).toContain('- 200 g rote Linsen')
    expect(text).toContain('- eine Prise Salz')
    expect(text).toContain('1. Linsen waschen\n2. Kochen')
    expect(text).toContain('Mit Zitrone servieren')
  })
})

describe('describeOp', () => {
  it('names what should have changed, per kind', () => {
    const ctx = { recipeName: 'Linsensuppe', categoryName: 'Suppen', ingredientName }
    expect(describeOp({ seq: 1, kind: 'update', id: 1, input }, ctx)).toMatchObject({
      name: 'Linsensuppe',
      action: 'Rezept bearbeiten',
    })
    expect(describeOp({ seq: 1, kind: 'rating', id: 1, rating: 4 }, ctx)).toEqual({
      name: 'Linsensuppe',
      action: 'Bewertung ändern',
      text: 'Linsensuppe\nBewertung: 4,0 von 5',
    })
    expect(describeOp({ seq: 1, kind: 'rating', id: 1, rating: 4.25 }, ctx).text).toBe(
      'Linsensuppe\nBewertung: 4,25 von 5',
    )
    expect(describeOp({ seq: 1, kind: 'categoryRecipes', categoryId: 5, recipeIds: [] }, ctx)).toMatchObject({
      name: 'Suppen',
    })
    expect(describeOp({ seq: 1, kind: 'delete', id: 9 }, { ingredientName })).toMatchObject({
      name: 'Rezept #9',
      action: 'Rezept löschen',
    })
  })
})
