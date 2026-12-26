import { describe, expect, it } from 'vitest'
import type { IngredientCategory, ShoppingItem } from '../api/protocol'
import { INGREDIENT_CATEGORIES } from '../catalog/ingredientCategories'
import {
  amountInput,
  categoryOrder,
  itemQuantity,
  parseAmountInput,
  recipeCount,
  recipeSections,
  hasRecipeItems,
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

describe('recipeSections (#887)', () => {
  const share = (
    recipeId: number,
    name: string | null,
    amount: number | null,
    unit: string | null = 'g',
    entry = null as number | null,
  ) => ({
    ...source(recipeId, name, entry),
    amount,
    unit,
  })
  const butter = (amount: number | null, sources: ShoppingItem['sources'], patch: Partial<ShoppingItem> = {}) =>
    item({ name: 'Butter', amount, unit: amount === null ? null : 'g', sources, manual: false, ...patch })
  const shown = (...items: ShoppingItem[]) =>
    recipeSections({ items }).map((s) => [s.label, s.rows.map((r) => [r.item.name, r.quantity, r.total])])

  it('shows an item in the section of every recipe, with its share and the whole amount', () => {
    const both = butter(500, [share(2, 'Kuchen', 200), share(1, 'Auflauf', 300)])
    expect(shown(both)).toEqual([
      ['Auflauf', [['Butter', '300 g', '500 g']]],
      ['Kuchen', [['Butter', '200 g', '500 g']]],
    ])
  })

  it('adds up several days of one recipe, and shows no total where it is the same', () => {
    const planned = butter(500, [share(1, 'Kuchen', 200, 'g', 7), share(1, 'Kuchen', 0.3, 'kg', 8)])
    expect(shown(planned)).toEqual([['Kuchen', [['Butter', '500 g', null]]]])
    expect(shown({ ...planned, amount: 900 })).toEqual([['Kuchen', [['Butter', '500 g', '900 g']]]])
    // Edited to the same amount in another unit.
    expect(shown({ ...planned, amount: 0.5, unit: 'kg' })).toEqual([['Kuchen', [['Butter', '500 g', null]]]])
  })

  it('shows only the total for an unknown share, also in copies from before', () => {
    expect(shown(butter(500, [share(1, 'Kuchen', null, null)]))).toEqual([['Kuchen', [['Butter', '', '500 g']]]])
    expect(shown(butter(500, [source(1, 'Kuchen')], { manual: undefined }))).toEqual([
      ['Kuchen', [['Butter', '', '500 g']]],
    ])
    expect(shown(butter(null, [share(1, 'Kuchen', null, null)]))).toEqual([['Kuchen', [['Butter', '', null]]]])
  })

  it('puts what was added by hand under „Ohne Rezept“, the rest beside the shares', () => {
    const manual = { manual: true }
    expect(shown(item({ name: 'Seife' }), butter(600, [share(1, 'Kuchen', 0.2, 'kg')], manual))).toEqual([
      ['Kuchen', [['Butter', '0,2 kg', '600 g']]],
      [
        'Ohne Rezept',
        [
          ['Seife', '', null],
          ['Butter', '400 g', '600 g'],
        ],
      ],
    ])
    for (const part of [share(1, 'Kuchen', null), share(1, 'Kuchen', 2, 'Stück'), share(1, 'Kuchen', 700)])
      expect(shown(butter(600, [part], manual))[1]).toEqual(['Ohne Rezept', [['Butter', '', '600 g']]])
    // Its recipe was deleted: nobody added it by hand, but it must not vanish.
    expect(shown(butter(600, []))).toEqual([['Ohne Rezept', [['Butter', '600 g', null]]]])
  })

  it('collects recipes without access before „Ohne Rezept“', () => {
    const mixed = butter(600, [share(1, 'Kuchen', 100), share(2, null, 200), share(3, null, 300)])
    expect(shown(item({ name: 'Seife' }), mixed)).toEqual([
      ['Kuchen', [['Butter', '100 g', '600 g']]],
      ['Rezepte ohne Zugriff', [['Butter', '500 g', '600 g']]],
      ['Ohne Rezept', [['Seife', '', null]]],
    ])
  })

  it('sorts by name, keeps equal names apart and leaves ticked items out', () => {
    const one = (id: number, name: string) => butter(100, [share(id, name, 100)])
    const items = [one(1, 'Zopf'), one(2, '{Vegan} Kuchen'), one(3, 'Äpfel im Teig'), one(4, 'Zopf')]
    expect(recipeSections({ items }).map((s) => [s.label, s.recipeId])).toEqual([
      ['Äpfel im Teig', 3],
      ['{Vegan} Kuchen', 2],
      ['Zopf', 1],
      ['Zopf', 4],
    ])
    // Two recipes of one name don't swap places as items are ticked.
    expect(recipeSections({ items: [...items].reverse() }).map((s) => s.recipeId)).toEqual([3, 2, 1, 4])
    const done = { ...items[0], checked: true }
    expect(recipeSections({ items: [done] })).toEqual([])
    expect([hasRecipeItems([done, item()]), hasRecipeItems(items)]).toEqual([false, true])
  })

  it('shows a unit without an amount („Prise“) for every recipe, also when the share is unknown', () => {
    const salt = (sources: ShoppingItem['sources'], patch: Partial<ShoppingItem> = {}) =>
      recipeSections({ items: [{ ...butter(null, sources), unit: 'Prise', ...patch }] })
        .flatMap((s) => s.rows)
        .map(({ quantity, total }) => [quantity, total])
    const pinch = ['Prise', null]
    expect(salt([share(1, 'A', null, 'Prise'), share(2, 'B', null, 'Prise')])).toEqual([pinch, pinch])
    expect(salt([share(1, 'A', null, 'Prise')], { manual: true })).toEqual([pinch, pinch])
    expect(salt([source(1, 'A')])).toEqual([pinch])
  })
})
