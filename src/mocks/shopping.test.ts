import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mockData, mockRequest as delayedRequest } from './index'
import { INGREDIENT_CATEGORIES } from '../catalog/ingredientCategories'
import type {
  IngredientCategory,
  ShoppingItemInput,
  ShoppingItemPatch,
  ShoppingList,
  ShoppingListSummary,
} from '../api/protocol'

const seed = structuredClone(mockData)
afterEach(() => {
  Object.assign(mockData, structuredClone(seed))
})

// Skips the mock's latency.
beforeAll(() => {
  vi.useFakeTimers()
})
afterAll(() => {
  vi.useRealTimers()
})
const mockRequest = async (type: string, payload?: unknown): Promise<unknown> => {
  const [result] = await Promise.allSettled([delayedRequest(type, payload), vi.runAllTimersAsync()])
  if (result.status === 'rejected') throw result.reason
  return result.value
}

const lists = () => mockRequest('shopping.lists') as Promise<ShoppingListSummary[]>
const get = (id: number, version?: number) => mockRequest('shopping.get', { id, version }) as Promise<ShoppingList>
const create = (name = 'Test', groupId?: number) =>
  mockRequest('shopping.create', { input: { name, groupId } }) as Promise<ShoppingList>
const add = (id: number, ...items: ShoppingItemInput[]) =>
  mockRequest('shopping.addItems', { id, items }) as Promise<ShoppingList>
const patch = (id: number, itemId: number, change: ShoppingItemPatch) =>
  mockRequest('shopping.updateItem', { id, itemId, patch: change }) as Promise<ShoppingList>
const lines = (list: ShoppingList) => list.items.map((i) => [i.name, i.amount, i.unit])

const butter = { name: 'Butter', ingredientId: 12 }

describe('mock data', () => {
  it('has a personal and a group list with open and checked items of several categories and with sources', async () => {
    const summaries = await lists()
    expect(summaries.map((l) => [l.name, l.groupId])).toEqual([
      ['WG-Einkauf', 1],
      ['Wocheneinkauf', null],
    ])
    for (const summary of summaries) {
      const { items, version } = await get(summary.id)
      expect(version).toBe(summary.version)
      expect(items).toHaveLength(summary.totalCount)
      expect(items.filter((i) => !i.checked)).toHaveLength(summary.openCount)
      expect(items.some((i) => i.checked && i.checkedBy !== null)).toBe(true)
      expect(new Set(items.map((i) => i.category)).size).toBeGreaterThan(1)
      expect(items.some((i) => i.sources.some((s) => s.recipeName !== null))).toBe(true)
      for (const item of items) {
        const entry = mockData.ingredients.find((i) => i.id === item.ingredientId)
        expect(item.category).toBe(entry?.category ?? 'sonstiges')
      }
    }
  })
})

describe('categories per list (#858)', () => {
  const categories = (list: ShoppingList) => list.items.map((i) => [i.name, i.category, i.defaultCategory])

  it('moves every item of the ingredient and remembers the choice in this list only', async () => {
    const { id } = await create()
    const added = await add(id, butter, { ...butter, unit: 'Stück', amount: 1 }, { name: 'Seife' })
    const standard = added.items[0].category
    await patch(id, added.items[1].id, { checked: true })
    const changed = await patch(id, added.items[0].id, { category: 'fisch' })
    expect(changed.version).toBe(added.version + 2)
    expect(changed).not.toHaveProperty('chosen')
    expect(categories(changed)).toEqual([
      ['Butter', 'fisch', standard],
      ['Butter', 'fisch', standard],
      ['Seife', 'sonstiges', 'sonstiges'],
    ])
    for (const { id: itemId } of changed.items) await mockRequest('shopping.removeItem', { id, itemId })
    expect(categories(await add(id, butter))).toEqual([['Butter', 'fisch', standard]])
    const other = await create()
    expect(categories(await add(other.id, butter))).toEqual([['Butter', standard, standard]])
  })

  it('remembers free text by its name, whatever the case, and forgets it on null or the default', async () => {
    const { id } = await create()
    const { items } = await add(id, { name: 'Seife' })
    await patch(id, items[0].id, { category: 'obst' })
    expect(categories(await add(id, { name: 'SEIFE' }))[1]).toEqual(['SEIFE', 'obst', 'sonstiges'])
    for (const back of [null, 'sonstiges'] as const) {
      await patch(id, items[0].id, { category: 'obst' })
      const reset = await patch(id, items[0].id, { category: back })
      expect(reset.items.every((i) => i.category === 'sonstiges')).toBe(true)
      expect(categories(await add(id, { name: 'Seife' })).pop()?.[1]).toBe('sonstiges')
    }
  })

  it('keeps the category when only the name changes, and remembers a choice for the new name', async () => {
    const { id } = await create()
    const { items } = await add(id, { name: 'Seife' })
    await patch(id, items[0].id, { category: 'obst' })
    expect(categories(await patch(id, items[0].id, { name: 'Shampoo' }))[0][1]).toBe('obst')
    await patch(id, items[0].id, { name: 'Duschgel', category: 'fisch' })
    expect(categories(await add(id, { name: 'Duschgel' }, { name: 'Shampoo' })).map((c) => c[1])).toEqual([
      'fisch',
      'fisch',
      'sonstiges',
    ])
  })

  it('refuses an unknown category and keeps the item', async () => {
    const { id } = await create()
    const { items } = await add(id, { name: 'Seife' })
    const unknown = { name: 'X', category: 'tiefkuehl' as IngredientCategory }
    await expect(patch(id, items[0].id, unknown)).rejects.toMatchObject({ status: 422 })
    expect((await get(id)).items[0]).toMatchObject({ name: 'Seife', category: 'sonstiges' })
  })
})

describe('merging', () => {
  it('sums 200 g and 0,3 kg of one ingredient into 500 g with both sources', async () => {
    const { id } = await create()
    await add(id, { ...butter, amount: 200, unit: 'g', recipeId: 2 })
    const list = await add(id, { ...butter, amount: 0.3, unit: 'kg', recipeId: 9, mealPlanEntryId: 1 })
    expect(lines(list)).toEqual([['Butter', 500, 'g']])
    expect(list.items[0].sources).toEqual([
      { recipeId: 2, recipeName: 'Saftiger Schokokuchen', mealPlanEntryId: null, amount: 200, unit: 'g' },
      { recipeId: 9, recipeName: 'American Pancakes', mealPlanEntryId: 1, amount: 0.3, unit: 'kg' },
    ])
  })

  it('merges within a batch, ignores the unit’s case and keeps the first line’s unit and note', async () => {
    const { id } = await create()
    const list = await add(
      id,
      { name: 'Milch', ingredientId: 14, amount: 0.5, unit: 'l' },
      { name: 'Milch', ingredientId: 14, amount: 250, unit: 'ml' },
      { name: 'Olivenöl', ingredientId: 6, amount: 2, unit: 'EL', note: 'mild' },
      { name: 'Olivenöl', ingredientId: 6, amount: 1, unit: 'el', note: 'kräftig' },
      { name: 'Salz', ingredientId: 17 },
      { name: 'Salz', ingredientId: 17 },
    )
    expect(lines(list)).toEqual([
      ['Milch', 750, 'ml'],
      ['Olivenöl', 3, 'EL'],
      ['Salz', null, null],
    ])
    expect(list.items[1].note).toBe('mild')
  })

  it('converts before it rounds, and lists the sources by recipe', async () => {
    const { id } = await create()
    await add(id, { ...butter, amount: 200, unit: 'g', recipeId: 9 })
    const list = await add(id, { ...butter, amount: 1 / 3, unit: 'kg', recipeId: 2 })
    expect(lines(list)).toEqual([['Butter', 533.333, 'g']])
    expect(list.items[0].sources.map((s) => s.recipeId)).toEqual([2, 9])
  })

  it('keeps pieces and grams, an amount and none, free text and a checked item as lines of their own', async () => {
    const { id } = await create()
    const first = await add(id, { ...butter, amount: 100, unit: 'g' })
    await patch(id, first.items[0].id, { checked: true })
    const list = await add(
      id,
      { ...butter, amount: 50, unit: 'g' },
      { ...butter, amount: 2, unit: 'Stück' },
      butter,
      { name: 'Kerzen' },
      { name: 'Kerzen' },
    )
    expect(lines(list)).toEqual([
      ['Butter', 100, 'g'],
      ['Butter', 50, 'g'],
      ['Butter', 2, 'Stück'],
      ['Butter', null, null],
      ['Kerzen', null, null],
      ['Kerzen', null, null],
    ])
    expect(list.items.map((i) => i.category).slice(-2)).toEqual(['sonstiges', 'sonstiges'])
  })

  it('refuses the whole batch for one invalid item, and more than 200 at once', async () => {
    const { id, version } = await create()
    const refused: ShoppingItemInput[] = [
      { name: ' ' },
      { name: 'x', amount: 0 },
      { name: 'x', unit: 'u'.repeat(41) },
      { name: 'x', note: 'n'.repeat(501) },
      { name: 'x', ingredientId: 999 },
      { name: 'x', recipeId: 999 },
      { name: 'x', mealPlanEntryId: 1 },
      { name: 'x', recipeId: 1, mealPlanEntryId: 1 },
    ]
    for (const item of refused) await expect(add(id, { name: 'gut' }, item)).rejects.toMatchObject({ status: 422 })
    await expect(add(id)).rejects.toMatchObject({ status: 422 })
    await expect(add(id, ...Array.from({ length: 201 }, () => ({ name: 'x' })))).rejects.toMatchObject({ status: 422 })
    expect(await get(id)).toMatchObject({ version, items: [] })
  })
})

describe('amounts per recipe (#886)', () => {
  const shares = (list: ShoppingList) => list.items[0].sources.map((s) => [s.recipeId, s.amount, s.unit])

  it('keeps what each recipe brought along, adding up the same one', async () => {
    const { id } = await create()
    await add(id, { ...butter, amount: 200, unit: 'g', recipeId: 9 })
    const both = await add(id, { ...butter, amount: 0.3, unit: 'kg', recipeId: 2 })
    expect(shares(both)).toEqual([
      [2, 0.3, 'kg'],
      [9, 200, 'g'],
    ])
    expect(both.items[0].manual).toBe(false)
    const more = await add(id, { ...butter, amount: 50, unit: 'g', recipeId: 2 })
    expect(shares(more)[0]).toEqual([2, 350, 'g'])
    // Editing the item leaves the shares alone.
    expect(shares(await patch(id, more.items[0].id, { amount: 900 }))).toEqual(shares(more))
  })

  it('is `manual` once something without a recipe went in, first or last', async () => {
    for (const order of [
      [9, undefined],
      [undefined, 9],
    ]) {
      const { id } = await create()
      const list = await add(id, ...order.map((recipeId) => ({ ...butter, amount: 100, unit: 'g', recipeId })))
      expect(list.items).toHaveLength(1)
      expect(list.items[0]).toMatchObject({ amount: 200, manual: true, sources: [{ recipeId: 9, amount: 100 }] })
    }
  })

  it('adds up the shares when a plan entry goes', async () => {
    const { id } = await create()
    const line = { ...butter, amount: 100, unit: 'g', recipeId: 9 }
    expect((await add(id, line, { ...line, mealPlanEntryId: 1 })).items[0].sources).toHaveLength(2)
    await mockRequest('mealPlan.remove', { id: 1 })
    expect(shares(await get(id))).toEqual([[9, 200, 'g']])
  })

  it('rounds a share once it is summed', async () => {
    const { id } = await create()
    const third = { ...butter, amount: 0.3333, unit: 'g', recipeId: 9 }
    expect(shares(await add(id, third))).toEqual([[9, 0.333, 'g']])
    expect(shares(await add(id, third))).toEqual([[9, 0.667, 'g']])
  })

  it('takes a recipe off: its own items go, shared ones keep the rest, ticked ones too', async () => {
    const { id } = await create()
    const g = { ...butter, unit: 'g' }
    let list = await add(id, { ...g, amount: 200, recipeId: 9 }, { ...g, amount: 300, recipeId: 2 })
    list = await add(id, { name: 'Salz', recipeId: 9 }, { name: 'Seife' })
    await patch(id, list.items[0].id, { checked: true })
    const remove = async (recipeId: number) =>
      (await mockRequest('shopping.removeRecipe', { id, recipeId })) as ShoppingList
    const rest = await remove(9)
    expect(rest.items.map((i) => [i.name, i.amount, i.checked])).toEqual([
      ['Butter', 300, true],
      ['Seife', null, false],
    ])
    expect(shares(rest)).toEqual([[2, 300, 'g']])
    expect(rest.version).toBeGreaterThan(list.version)
    await expect(remove(9)).rejects.toMatchObject({ status: 404 })
    expect((await remove(2)).items.map((i) => i.name)).toEqual(['Seife'])
  })
})

describe('changing items', () => {
  it('sets `checked` instead of toggling: a second `true` leaves the version alone', async () => {
    const { version } = await get(1)
    const once = await patch(1, 1, { checked: true })
    expect(once.version).toBe(version + 1)
    expect(once.items.find((i) => i.id === 1)).toMatchObject({ checked: true, checkedBy: 1 })
    expect(await patch(1, 1, { checked: true })).toEqual(once)
    const open = await patch(1, 1, { checked: false })
    expect(open.version).toBe(version + 2)
    expect(open.items.find((i) => i.id === 1)).toMatchObject({ checked: false, checkedBy: null, checkedAt: null })
  })

  it('changes fields, clears them with null and moves an item', async () => {
    const list = await patch(1, 6, { name: ' Küchentücher ', amount: 1.23456, unit: null, note: 'weiß', position: 0 })
    expect(list.items[0]).toMatchObject({ id: 6, name: 'Küchentücher', amount: 1.235, unit: null, note: 'weiß' })
    expect(list.items.map((i) => i.position)).toEqual(list.items.map((_, i) => i))
    const last = await patch(1, 6, { amount: null, note: null, position: 99 })
    expect(last.items[last.items.length - 1]).toMatchObject({ id: 6, amount: null, note: null })
  })

  it('refuses a negative position', async () => {
    await expect(patch(1, 1, { position: -1 })).rejects.toMatchObject({ status: 422 })
  })

  it('removes one item, and with clearChecked only the checked ones', async () => {
    const before = await get(1)
    await mockRequest('shopping.removeItem', { id: 1, itemId: 1 })
    const cleared = (await mockRequest('shopping.clearChecked', { id: 1 })) as ShoppingList
    expect(cleared.items.map((i) => i.id)).toEqual(
      before.items.filter((i) => !i.checked && i.id !== 1).map((i) => i.id),
    )
    expect(cleared.version).toBe(before.version + 2)
    expect(await mockRequest('shopping.clearChecked', { id: 1 })).toEqual(cleared)
  })

  it('answers 404 for an unknown item', async () => {
    await expect(patch(1, 9, { checked: true })).rejects.toMatchObject({ status: 404 })
    await expect(mockRequest('shopping.removeItem', { id: 1, itemId: 999 })).rejects.toMatchObject({ status: 404 })
  })
})

describe('lists', () => {
  it('creates, renames and deletes, with the name rules', async () => {
    const list = await create(' Baumarkt ', 2)
    expect(list).toMatchObject({ name: 'Baumarkt', groupId: 2, items: [], createdBy: 1 })
    const renamed = (await mockRequest('shopping.rename', { id: list.id, name: 'Garten' })) as ShoppingList
    expect(renamed).toMatchObject({ name: 'Garten', version: list.version + 1 })
    await expect(create(' ')).rejects.toMatchObject({ status: 422 })
    await expect(create('x'.repeat(61))).rejects.toMatchObject({ status: 422 })
    await mockRequest('shopping.remove', { id: list.id })
    await expect(get(list.id)).rejects.toMatchObject({ status: 404 })
  })

  it('keeps an order of the categories per list, and refuses an incomplete one (#857)', async () => {
    const sort = (id: number, order: IngredientCategory[] | null) =>
      mockRequest('shopping.setCategoryOrder', { id, order }) as Promise<ShoppingList>
    const before = await get(1)
    expect(before.categoryOrder).toEqual(INGREDIENT_CATEGORIES)
    const order = [...INGREDIENT_CATEGORIES].reverse()
    expect(await sort(1, order)).toMatchObject({ categoryOrder: order, version: before.version + 1 })
    expect((await sort(1, order)).version).toBe(before.version + 1)
    expect((await get(2)).categoryOrder).toEqual(INGREDIENT_CATEGORIES)
    for (const bad of [
      order.slice(1),
      [...order.slice(1), 'obst'],
      [...order.slice(1), 'tiefkuehl'],
      [...order, 'obst'],
    ])
      await expect(sort(1, bad as IngredientCategory[])).rejects.toMatchObject({ status: 422 })
    await expect(sort(999, order)).rejects.toMatchObject({ status: 404 })
    expect((await get(1)).categoryOrder).toEqual(order)
    expect(await sort(1, null)).toMatchObject({
      categoryOrder: INGREDIENT_CATEGORIES,
      version: before.version + 2,
    })
  })

  it('answers „unchanged“ only for the current version', async () => {
    const { version } = await get(1)
    expect(await get(1, version)).toBe('unchanged')
    expect(await get(1, version - 1)).toMatchObject({ id: 1, version })
  })

  it('hides lists of groups the user isn’t in', async () => {
    await expect(create('x', 3)).rejects.toMatchObject({ status: 404 })
    mockData.groups.find((g) => g.id === 1)!.owner = 2
    await expect(get(2)).rejects.toMatchObject({ status: 404 })
    expect((await lists()).map((l) => l.id)).toEqual([1])
  })

  it('follows a deleted recipe, a removed plan entry and a deleted group, and moves the version', async () => {
    const { id } = await create()
    const before = await add(id, { ...butter, recipeId: 9, mealPlanEntryId: 1 }, { name: 'Zwiebel', recipeId: 1 })
    await mockRequest('mealPlan.remove', { id: 1 })
    const unplanned = await get(id)
    expect(unplanned.version).toBeGreaterThan(before.version)
    expect(unplanned.items[0].sources).toMatchObject([{ recipeId: 9, mealPlanEntryId: null }])
    await mockRequest('recipes.delete', { id: 1 })
    const after = await get(id)
    expect(after.version).toBeGreaterThan(unplanned.version)
    expect(after.items.map((i) => [i.name, i.sources.length])).toEqual([
      ['Butter', 1],
      ['Zwiebel', 0],
    ])
    await mockRequest('groups.delete', { id: 1 })
    await expect(get(2)).rejects.toMatchObject({ status: 404 })
  })
})
