// The mock's shopping lists (#822): the backend's answers (Backend #659) over the in-memory lists of `mockData`.
import type {
  Ingredient,
  IngredientCategory,
  MealPlanEntryId,
  RecipeId,
  ShoppingItem,
  ShoppingItemInput,
  ShoppingItemPatch,
  ShoppingItemSource,
  ShoppingList,
  ShoppingListInput,
  ShoppingListSummary,
  UserId,
} from '../api/protocol'
import { ApiError } from '../api/http'
import {
  SHOPPING_BATCH_MAX,
  SHOPPING_LIST_ITEMS_MAX,
  SHOPPING_LIST_NAME_MAX,
  SHOPPING_UNCHANGED,
  checkedCategoryOrder,
  checkedItemInput,
  checkedItemPatch,
  checkedName,
  mergedQuantity,
  roundAmount,
  shoppingUnprocessable,
  totalQuantity,
  withoutShare,
  type Quantity,
} from '../api/shopping'
import { effectiveRole, type AccessData } from './access'

// The recipe's name is looked up on every read, so a renamed or no longer visible recipe shows that.
type MockSource = Omit<ShoppingItemSource, 'recipeName'>
type MockItem = Omit<ShoppingItem, 'sources'> & { sources: MockSource[] }
// `chosen`: the categories the list remembers, by `choiceKey` (#858).
export type MockShoppingList = Omit<ShoppingList, 'items'> & {
  items: MockItem[]
  chosen?: Record<string, IngredientCategory>
}

type Data = AccessData & {
  ingredients: Ingredient[]
  mealPlan: { id: MealPlanEntryId; groupId: number | null; recipeId: RecipeId | null }[]
  shoppingLists: MockShoppingList[]
}

const notFound = (what: string) => new ApiError(`${what} not found`, 404, 'NOT_FOUND', true)
const now = () => new Date().toISOString().replace(/Z$/, '+00:00')
const shareOf = ({ amount = null, unit = null }: Partial<Quantity>): Quantity => ({ amount, unit })
// The same recipe and plan entry again adds to its share.
function addSource(sources: MockSource[], source: MockSource) {
  const same = sources.find((s) => sameSource(s, source))
  if (same) Object.assign(same, totalQuantity([shareOf(same), shareOf(source)]))
  else sources.push(source)
}
const sameSource = (a: MockSource, b: MockSource) =>
  a.recipeId === b.recipeId && a.mealPlanEntryId === b.mealPlanEntryId

// What a category is remembered for: the catalog entry, or free text by its name.
const choiceKey = ({ ingredientId, name }: Pick<ShoppingItem, 'ingredientId' | 'name'>) =>
  ingredientId === null ? `name:${name.toLowerCase()}` : `id:${ingredientId}`

export function createShoppingMock(data: Data, me: UserId) {
  let nextId = 10_000
  // The recipe names the lists last showed; a rename moves the version of every list naming the recipe.
  const shownNames = new Map<RecipeId, string>()

  const inMyGroups = (groupId: number) =>
    data.groups.some((g) => g.id === groupId && (g.owner === me || g.members.includes(me)))
  const defaultCategory = (ingredientId: number | null) =>
    data.ingredients.find((i) => i.id === ingredientId)?.category ?? 'sonstiges'
  const recipeOf = (id: RecipeId) => data.recipes.find((r) => r.id === id)

  function touch(list: MockShoppingList) {
    list.version++
    list.updatedAt = now()
  }

  // The backend's cascades (deleted group, recipe or plan entry, renamed recipe), caught up before each request, so
  // the other mock handlers need not know the lists.
  function applyCascades() {
    data.shoppingLists = data.shoppingLists.filter(
      (l) => l.groupId === null || data.groups.some((g) => g.id === l.groupId),
    )
    const renamed = new Set<RecipeId>()
    for (const { id, name } of data.recipes) {
      const shown = shownNames.get(id)
      if (shown !== undefined && shown !== name) renamed.add(id)
      shownNames.set(id, name)
    }
    for (const list of data.shoppingLists) {
      let changed = false
      for (const item of list.items) {
        const kept: MockSource[] = []
        for (const source of item.sources) {
          if (!recipeOf(source.recipeId)) {
            changed = true
            continue
          }
          if (renamed.has(source.recipeId)) changed = true
          const entryGone =
            source.mealPlanEntryId !== null && !data.mealPlan.some((e) => e.id === source.mealPlanEntryId)
          if (entryGone) changed = true
          const next = entryGone ? { ...source, mealPlanEntryId: null } : source
          addSource(kept, { ...next })
        }
        item.sources = kept
      }
      if (changed) touch(list)
    }
  }

  const visibleLists = () => data.shoppingLists.filter((l) => l.groupId === null || inMyGroups(l.groupId))

  function findList(id: unknown): MockShoppingList {
    const list = visibleLists().find((l) => l.id === id)
    if (!list) throw notFound('Shopping list')
    return list
  }

  function findItem(list: MockShoppingList, itemId: unknown): MockItem {
    const item = list.items.find((i) => i.id === itemId)
    if (!item) throw notFound('Shopping list item')
    return item
  }

  function toWire({ chosen: _, ...list }: MockShoppingList): ShoppingList {
    const items = structuredClone(list.items).sort((a, b) => a.position - b.position || a.id - b.id)
    return {
      ...list,
      categoryOrder: list.categoryOrder ?? checkedCategoryOrder(null),
      items: items.map((item) => ({
        ...item,
        defaultCategory: defaultCategory(item.ingredientId),
        manual: item.manual ?? false,
        sources: item.sources
          .map((source) => {
            const recipe = recipeOf(source.recipeId)
            return {
              ...source,
              ...shareOf(source),
              ...(source.amount != null && { amount: roundAmount(source.amount) }),
              recipeName: recipe && effectiveRole(recipe, data, me) !== 'other' ? recipe.name : null,
            }
          })
          .sort((a, b) => a.recipeId - b.recipeId || (a.mealPlanEntryId ?? 0) - (b.mealPlanEntryId ?? 0)),
      })),
    }
  }

  const toSummary = (list: MockShoppingList): ShoppingListSummary => ({
    id: list.id,
    groupId: list.groupId,
    name: list.name,
    openCount: list.items.filter((i) => !i.checked).length,
    totalCount: list.items.length,
    version: list.version,
    updatedAt: list.updatedAt,
  })

  function checkSource({ recipeId, mealPlanEntryId }: ShoppingItemInput) {
    if (recipeId === undefined) return
    const recipe = recipeOf(recipeId)
    if (!recipe || effectiveRole(recipe, data, me) === 'other')
      throw shoppingUnprocessable('items.recipeId: you cannot see this recipe')
    if (mealPlanEntryId === undefined) return
    const entry = data.mealPlan.find((e) => e.id === mealPlanEntryId && e.recipeId === recipeId)
    if (!entry || (entry.groupId !== null && !inMyGroups(entry.groupId)))
      throw shoppingUnprocessable('items.mealPlanEntryId: not an entry of your plans for this recipe')
  }

  function addItem(items: MockItem[], input: ShoppingItemInput, chosen: MockShoppingList['chosen'] = {}) {
    const checked = checkedItemInput(input)
    checkSource(input)
    const ingredient =
      checked.ingredientId === null ? undefined : data.ingredients.find((i) => i.id === checked.ingredientId)
    if (checked.ingredientId !== null && !ingredient)
      throw shoppingUnprocessable('items.ingredientId: unknown ingredient')

    let target: MockItem | undefined
    if (ingredient)
      for (const item of [...items].sort((a, b) => a.position - b.position || a.id - b.id)) {
        if (item.checked || item.ingredientId !== ingredient.id) continue
        const sum = mergedQuantity(item, checked)
        if (!sum) continue
        Object.assign(item, sum)
        target = item
        break
      }
    if (!target) {
      target = {
        ...checked,
        amount: checked.amount === null ? null : roundAmount(checked.amount),
        id: nextId++,
        position: items.reduce((max, i) => Math.max(max, i.position + 1), 0),
        category: chosen[choiceKey(checked)] ?? defaultCategory(checked.ingredientId),
        checked: false,
        checkedBy: null,
        checkedAt: null,
        createdBy: me,
        createdAt: now(),
        manual: false,
        sources: [],
      }
      items.push(target)
    }
    if (input.recipeId === undefined) {
      target.manual = true
      return
    }
    // Rounded only once summed or sent, as in the backend.
    const share = shareOf(checked)
    addSource(target.sources, { recipeId: input.recipeId, mealPlanEntryId: input.mealPlanEntryId ?? null, ...share })
  }

  function addItems(list: MockShoppingList, inputs: ShoppingItemInput[]) {
    if (inputs.length === 0 || inputs.length > SHOPPING_BATCH_MAX)
      throw shoppingUnprocessable(`items must have 1 to ${SHOPPING_BATCH_MAX} entries`)
    // On a copy: one invalid item and nothing of the batch is kept.
    const items = structuredClone(list.items)
    for (const input of inputs) addItem(items, input, list.chosen)
    if (items.length > SHOPPING_LIST_ITEMS_MAX)
      throw shoppingUnprocessable(`a list holds at most ${SHOPPING_LIST_ITEMS_MAX} items`)
    list.items = items
    touch(list)
  }

  function updateItem(list: MockShoppingList, itemId: unknown, patch: ShoppingItemPatch) {
    if (patch.position !== undefined && (!Number.isInteger(patch.position) || patch.position < 0))
      throw shoppingUnprocessable('position must be 0 or greater')
    const item = findItem(list, itemId)
    const before = JSON.stringify(list.items)
    Object.assign(item, checkedItemPatch(patch))
    if (patch.checked !== undefined && patch.checked !== item.checked)
      Object.assign(item, {
        checked: patch.checked,
        checkedBy: patch.checked ? me : null,
        checkedAt: patch.checked ? now() : null,
      })
    if (patch.position !== undefined) {
      const others = list.items.filter((i) => i !== item).sort((a, b) => a.position - b.position || a.id - b.id)
      others.splice(patch.position, 0, item)
      others.forEach((i, index) => (i.position = index))
    }
    if (patch.category !== undefined) {
      const key = choiceKey(item)
      const standard = defaultCategory(item.ingredientId)
      const category = patch.category ?? standard
      const { [key]: _, ...others } = list.chosen ?? {}
      list.chosen = category === standard ? others : { ...others, [key]: category }
      for (const other of list.items) if (choiceKey(other) === key) other.category = category
    }
    // Repeating a request changes nothing, not even the version.
    if (JSON.stringify(list.items) !== before) touch(list)
  }

  function removeRecipe(list: MockShoppingList, recipeId: unknown) {
    if (!list.items.some((i) => i.sources.some((s) => s.recipeId === recipeId)))
      throw notFound('Recipe on this shopping list')
    list.items = list.items.filter((item) => {
      const removed = item.sources.filter((s) => s.recipeId === recipeId)
      if (removed.length === 0) return true
      item.sources = item.sources.filter((s) => s.recipeId !== recipeId)
      const total = totalQuantity(removed.map(shareOf))
      const rest = withoutShare(item, item.manual ?? false, total, item.sources.map(shareOf))
      if (rest) Object.assign(item, rest)
      return rest !== null
    })
    touch(list)
  }

  return {
    handle(type: string, payload: Record<string, unknown> = {}): unknown {
      applyCascades()
      switch (type) {
        case 'shopping.lists':
          return visibleLists()
            .map(toSummary)
            .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'de') || a.id - b.id)
        case 'shopping.create': {
          const { name, groupId = null } = payload.input as ShoppingListInput & { groupId?: number | null }
          const checked = checkedName(name, SHOPPING_LIST_NAME_MAX)
          if (groupId !== null && !inMyGroups(groupId)) throw notFound('Group')
          const list: MockShoppingList = {
            id: nextId++,
            groupId,
            name: checked,
            version: 1,
            createdBy: me,
            updatedAt: now(),
            items: [],
          }
          data.shoppingLists.push(list)
          return toWire(list)
        }
        case 'shopping.rename': {
          const list = findList(payload.id)
          const name = checkedName(payload.name as string, SHOPPING_LIST_NAME_MAX)
          if (name !== list.name) {
            list.name = name
            touch(list)
          }
          return toWire(list)
        }
        case 'shopping.setCategoryOrder': {
          const list = findList(payload.id)
          const order = checkedCategoryOrder(payload.order as IngredientCategory[] | null)
          if (order.join() !== (list.categoryOrder ?? checkedCategoryOrder(null)).join()) {
            list.categoryOrder = order
            touch(list)
          }
          return toWire(list)
        }
        case 'shopping.remove': {
          const list = findList(payload.id)
          data.shoppingLists = data.shoppingLists.filter((l) => l !== list)
          return undefined
        }
        case 'shopping.get': {
          const list = findList(payload.id)
          return payload.version === list.version ? SHOPPING_UNCHANGED : toWire(list)
        }
        case 'shopping.addItems': {
          const list = findList(payload.id)
          addItems(list, payload.items as ShoppingItemInput[])
          return toWire(list)
        }
        case 'shopping.updateItem': {
          const list = findList(payload.id)
          updateItem(list, payload.itemId, payload.patch as ShoppingItemPatch)
          return toWire(list)
        }
        case 'shopping.removeItem': {
          const list = findList(payload.id)
          const item = findItem(list, payload.itemId)
          list.items = list.items.filter((i) => i !== item)
          touch(list)
          return undefined
        }
        case 'shopping.clearChecked': {
          const list = findList(payload.id)
          const open = list.items.filter((i) => !i.checked)
          if (open.length !== list.items.length) {
            list.items = open
            touch(list)
          }
          return toWire(list)
        }
        case 'shopping.removeRecipe': {
          const list = findList(payload.id)
          removeRecipe(list, payload.recipeId)
          return toWire(list)
        }
        default:
          throw new Error(`[mock] no handler for message type "${type}"`)
      }
    },
  }
}
