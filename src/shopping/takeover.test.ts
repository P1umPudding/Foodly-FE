import { describe, expect, it } from 'vitest'
import type { Ingredient, RecipeIngredient, Tag } from '../api/protocol'
import { chosenFactor, isPantry, servingsFactor, takeoverGroups } from './takeover'

const entry = (id: number, name: string, category: Ingredient['category']) =>
  ({ id, name, plural: null, aliases: [], category }) as unknown as Ingredient
const catalog = {
  1: entry(1, 'Mehl', 'getreide_backwaren' as Ingredient['category']),
  2: entry(2, 'Oregano', 'gewuerze'),
  3: entry(3, 'Olivenöl', 'oele_fette'),
  4: entry(4, 'Margarine', 'oele_fette'),
}
const tags = { Vegan: { id: 'Vegan', svg: null } as unknown as Tag }
const line = (over: Partial<RecipeIngredient>) =>
  ({ id: 1, amount: null, amountPrefix: null, unit: null, text: null, ingredient: null, ...over }) as RecipeIngredient
const mehl = { id: 1, name: 'Mehl' } as unknown as RecipeIngredient['ingredient']

const take = (lines: RecipeIngredient[], factor = 1, id = 7) =>
  takeoverGroups(
    [{ recipe: { id, name: 'Pizza', sections: [{ ingredients: lines }] as never }, factor }],
    catalog,
    tags,
  ).flatMap((g) => g.rows)
const input = (over: Partial<RecipeIngredient>, factor?: number) => take([line(over)], factor)[0].input

describe('chosenFactor', () => {
  it.each([
    [1.5, 4, 4, 1.5],
    [1.5, null, null, 1.5],
    // 6 servings chosen, the recipe is for 2 by now.
    [1.5, 4, 2, 3],
    [1.5, null, 4, 1],
    [1.5, 4, null, 1],
  ])('×%s on %s, now %s, is ×%s', (factor, shown, now, expected) => {
    expect(chosenFactor(factor, shown, now)).toBe(expected)
  })
})

describe('servingsFactor', () => {
  it('is servings by recipe size, and 1 without either', () => {
    expect(servingsFactor(2, 4)).toBe(0.5)
    expect(servingsFactor(null, 4)).toBe(1)
    expect(servingsFactor(2, null)).toBe(1)
  })
})

describe('amounts', () => {
  it('halves for 2 of 4 servings', () => {
    expect(input({ amount: '500', unit: 'g', ingredient: mehl }, servingsFactor(2, 4))).toEqual({
      name: 'Mehl',
      ingredientId: 1,
      recipeId: 7,
      amount: 250,
      unit: 'g',
    })
  })
  it('reads fractions, takes the upper end of a range and rounds to three places', () => {
    expect(input({ amount: '1/2', text: 'Gurke' }).amount).toBe(0.5)
    expect(input({ amount: '2-3', text: 'Eier' }, 2).amount).toBe(6)
    expect(input({ amount: '1', text: 'Ei' }, 1 / 3).amount).toBe(0.333)
  })
  it('sends „etwas“ as a note without amount', () => {
    expect(input({ amount: 'etwas', text: 'Rahm' })).toEqual({ name: 'Rahm', note: 'etwas', recipeId: 7 })
  })
  it('drops an amount that rounds to 0 or is too large, but keeps the item', () => {
    expect(input({ amount: '0,001', text: 'Hefe' }, 0.1)).not.toHaveProperty('amount')
    expect(input({ amount: '999999999', text: 'Reis' }, 2)).not.toHaveProperty('amount')
  })
})

describe('texts', () => {
  it('puts prefix and extra text of a catalog ingredient into the note', () => {
    expect(input({ amountPrefix: 'ca.', amount: '2', text: 'gesiebt', ingredient: mehl }).note).toBe('ca., gesiebt')
  })
  it('cuts to the server’s limits, in characters', () => {
    const sent = input({ text: '🍅'.repeat(201), unit: 'x'.repeat(41), amountPrefix: 'y'.repeat(501) })
    expect([...sent.name]).toHaveLength(200)
    expect(sent.unit).toHaveLength(40)
    expect(sent.note).toHaveLength(500)
  })
  it('resolves tags and skips rows without a name', () => {
    expect(take([line({ text: '{Vegan} Käse' }), line({ amount: '2' })]).map((r) => r.input.name)).toEqual([
      'Vegan Käse',
    ])
  })
  it('sends no recipe id for a recipe the server does not know yet', () => {
    expect(take([line({ text: 'Mehl' })], 1, -3)[0].input).not.toHaveProperty('recipeId')
  })
})

it('knows spices, oils, salt, pepper and water as pantry, but not margarine', () => {
  expect(isPantry('Oregano', catalog[2])).toBe(true)
  expect(isPantry('Olivenöl', catalog[3])).toBe(true)
  expect(isPantry('Margarine', catalog[4])).toBe(false)
  for (const name of ['Salz', 'Wasser', 'Salz und Pfeffer', 'salz, pfeffer'])
    expect(isPantry(name, undefined)).toBe(true)
  for (const name of ['Salzstangen', 'Wassermelone', 'Mehl']) expect(isPantry(name, undefined)).toBe(false)
})
