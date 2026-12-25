import { describe, expect, it } from 'vitest'
import type { IngredientCategory, ShoppingItem } from '../api/protocol'
import { INGREDIENT_CATEGORIES } from '../catalog/ingredientCategories'
import {
  amountInput,
  categoryOrder,
  itemQuantity,
  parseAmountInput,
  recipeCount,
  sectionItems,
  sourceNames,
} from './items'

let nextId = 1
const item = (patch: Partial<ShoppingItem> = {}): ShoppingItem => ({
  id: nextId++,
  position: 0,
  name: 'X',
  ingredientId: null,
  category: 'sonstiges',
  amount: null,
  unit: null,
  note: null,
  checked: false,
  checkedBy: null,
  checkedAt: null,
  createdBy: 1,
  createdAt: '2026-12-16T18:00:00+00:00',
  sources: [],
  ...patch,
})
const source = (recipeId: number, recipeName: string | null, mealPlanEntryId: number | null = null) => ({
  recipeId,
  recipeName,
  mealPlanEntryId,
})

describe('sectionItems', () => {
  it('groups open items by area, in the catalog’s order without one of the list’s own, and puts ticked ones apart', () => {
    const { open, done } = sectionItems({
      items: [
        item({ name: 'Spülmittel' }),
        item({ name: 'Milch', category: 'milchprodukte_eier' }),
        item({ name: 'Zwiebel', category: 'gemuese' }),
        item({ name: 'Apfel', category: 'obst', checked: true }),
        item({ name: 'Ei', category: 'milchprodukte_eier' }),
      ],
    })
    expect(open.map((s) => [s.label, s.items.map((i) => i.name)])).toEqual([
      ['Gemüse', ['Zwiebel']],
      ['Milchprodukte & Eier', ['Milch', 'Ei']],
      ['Sonstiges', ['Spülmittel']],
    ])
    expect(done.map((i) => i.name)).toEqual(['Apfel'])
  })

  it('keeps an item of an unknown area under „Sonstiges“', () => {
    const { open } = sectionItems({ items: [item({ category: 'tiefkuehl' as ShoppingItem['category'] })] })
    expect(open.map((s) => s.label)).toEqual(['Sonstiges'])
  })

  it('follows the list’s own order', () => {
    const items = [item({ category: 'gemuese' }), item({ category: 'fisch' }), item()]
    const labels = (order: IngredientCategory[]) =>
      sectionItems({ items, categoryOrder: order }).open.map((s) => s.label)
    expect(labels(['sonstiges', 'fisch', 'gemuese'])).toEqual(['Sonstiges', 'Fisch', 'Gemüse'])
    expect(labels(['fisch', 'gemuese', 'sonstiges'])).toEqual(['Fisch', 'Gemüse', 'Sonstiges'])
  })
})

it('categoryOrder holds every category once, whatever was stored', () => {
  expect(categoryOrder({})).toEqual(INGREDIENT_CATEGORIES)
  const order = categoryOrder({ categoryOrder: ['fisch', 'tiefkuehl' as IngredientCategory, 'obst', 'fisch'] })
  expect(order.slice(0, 3)).toEqual(['fisch', 'obst', 'gemuese'])
  expect([...order].sort()).toEqual([...INGREDIENT_CATEGORIES].sort())
})

it('sourceNames names each recipe once and leaves out the ones without a name', () => {
  expect(
    sourceNames(item({ sources: [source(1, 'A', 7), source(2, null), source(1, 'A', 8), source(3, 'B')] })),
  ).toEqual(['A', 'B'])
})

it('recipeCount counts different recipes over all items, also those without a name', () => {
  expect(
    recipeCount([item({ sources: [source(1, 'A'), source(2, null)] }), item({ sources: [source(1, 'A', 5)] })]),
  ).toBe(2)
  expect(recipeCount([item()])).toBe(0)
})

it('reads and shows German amounts', () => {
  expect(['1,5', ' 2 ', '1/2', '1.000', ''].map(parseAmountInput)).toEqual([1.5, 2, 0.5, 1000, null])
  expect(['etwas', '1-2', '0', '-1', '9999999999'].map(parseAmountInput)).toEqual(Array(5).fill('invalid'))
  expect([amountInput(1.5), amountInput(1500), amountInput(null)]).toEqual(['1,5', '1500', ''])
  expect(itemQuantity({ amount: 1.5, unit: 'kg' })).toBe('1,5 kg')
  expect(itemQuantity({ amount: null, unit: null })).toBe('')
})
