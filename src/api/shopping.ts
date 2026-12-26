// The shopping lists' REST calls (Backend #659, spec B-E) and the item rules of the mock: checks, merging, updating.
// index.ts picks the branch (`foodly.shopping`).

import { ApiError } from './http'
import { rest } from './rest'
import { INGREDIENT_CATEGORIES, isIngredientCategory } from '../catalog/ingredientCategories'
import type {
  IngredientCategory,
  RecipeId,
  ShoppingItemId,
  ShoppingItemInput,
  ShoppingItemPatch,
  ShoppingList,
  ShoppingListId,
  ShoppingListInput,
  ShoppingListSummary,
} from './protocol'

export const SHOPPING_LIST_NAME_MAX = 60
export const SHOPPING_ITEM_NAME_MAX = 200
export const SHOPPING_UNIT_MAX = 40
export const SHOPPING_NOTE_MAX = 500
export const SHOPPING_BATCH_MAX = 200
export const SHOPPING_LIST_ITEMS_MAX = 500
const AMOUNT_LIMIT = 1e9

// What `foodly.shopping.get` answers instead of the list when the known version is still current (304).
export const SHOPPING_UNCHANGED = 'unchanged'

export const shoppingRest = {
  lists: (): Promise<ShoppingListSummary[]> =>
    rest.get<{ data: ShoppingListSummary[] }>('/shopping-lists').then((res) => res.data),
  create: (input: ShoppingListInput): Promise<ShoppingList> => rest.post<ShoppingList>('/shopping-lists', input),
  rename: (id: ShoppingListId, name: string): Promise<ShoppingList> =>
    rest.put<ShoppingList>(`/shopping-lists/${id}`, { name }),
  // null: back to the catalog's order.
  setCategoryOrder: (id: ShoppingListId, order: IngredientCategory[] | null): Promise<ShoppingList> =>
    rest.put<ShoppingList>(`/shopping-lists/${id}/category-order`, { order }),
  remove: (id: ShoppingListId): Promise<void> => rest.del(`/shopping-lists/${id}`),
  get: async (
    id: ShoppingListId,
    version?: number,
    signal?: AbortSignal,
  ): Promise<ShoppingList | typeof SHOPPING_UNCHANGED> =>
    version === undefined
      ? rest.get<ShoppingList>(`/shopping-lists/${id}`)
      : ((await rest.getIfChanged<ShoppingList>(`/shopping-lists/${id}`, `"${version}"`, signal)) ??
        SHOPPING_UNCHANGED),
  addItems: (id: ShoppingListId, items: ShoppingItemInput[]): Promise<ShoppingList> =>
    rest.post<ShoppingList>(`/shopping-lists/${id}/items`, { items }),
  updateItem: (
    id: ShoppingListId,
    itemId: ShoppingItemId,
    patch: ShoppingItemPatch,
    signal?: AbortSignal,
  ): Promise<ShoppingList> => rest.patch<ShoppingList>(`/shopping-lists/${id}/items/${itemId}`, patch, signal),
  removeItem: (id: ShoppingListId, itemId: ShoppingItemId): Promise<void> =>
    rest.del(`/shopping-lists/${id}/items/${itemId}`),
  clearChecked: (id: ShoppingListId): Promise<ShoppingList> =>
    rest.post<ShoppingList>(`/shopping-lists/${id}/clear-checked`),
  removeRecipe: (id: ShoppingListId, recipeId: RecipeId): Promise<ShoppingList> =>
    rest.delAnswer<ShoppingList>(`/shopping-lists/${id}/recipes/${recipeId}`),
}

// --- Item rules for the mock. They mirror the backend's answers (422 UNPROCESSABLE).

export const shoppingUnprocessable = (message: string) => new ApiError(message, 422, 'UNPROCESSABLE', true)

export function checkedName(name: string, max: number): string {
  const trimmed = name.trim()
  const length = [...trimmed].length
  if (length === 0 || length > max) throw shoppingUnprocessable(`name must have 1 to ${max} characters`)
  return trimmed
}

export function checkedCategoryOrder(order: IngredientCategory[] | null): IngredientCategory[] {
  if (order === null) return [...INGREDIENT_CATEGORIES]
  if (order.length !== INGREDIENT_CATEGORIES.length || !INGREDIENT_CATEGORIES.every((c) => order.includes(c)))
    throw shoppingUnprocessable('order must hold every category exactly once')
  return [...order]
}

// Blank counts as absent.
function checkedOptional(field: string, value: string | null | undefined, max: number): string | null {
  const trimmed = value?.trim() ?? ''
  if ([...trimmed].length > max) throw shoppingUnprocessable(`${field} must be at most ${max} characters`)
  return trimmed === '' ? null : trimmed
}

// What the column stores (three decimals).
export const roundAmount = (amount: number) => Math.round(amount * 1000) / 1000
export const fitsAmount = (amount: number) => amount > 0 && amount < AMOUNT_LIMIT

function checkedAmount(amount: number | null | undefined): number | null {
  if (amount === null || amount === undefined) return null
  if (!fitsAmount(roundAmount(amount)))
    throw shoppingUnprocessable('amount must be greater than 0 and below 1000000000')
  return amount
}

export type Quantity = { amount: number | null; unit: string | null }

const DIMENSIONS: Record<string, { base: string; factor: number } | undefined> = {
  g: { base: 'g', factor: 1 },
  kg: { base: 'g', factor: 1000 },
  ml: { base: 'ml', factor: 1 },
  l: { base: 'ml', factor: 1000 },
}

// The sum of two quantities of one ingredient, or null if they stay separate lines.
export function mergedQuantity(a: Quantity, b: Quantity): Quantity | null {
  const unitA = a.unit?.toLowerCase() ?? null
  const unitB = b.unit?.toLowerCase() ?? null
  if (a.amount === null || b.amount === null)
    return a.amount === b.amount && unitA === unitB ? { amount: null, unit: a.unit } : null
  let sum: { amount: number; unit: string | null }
  if (unitA === unitB) sum = { amount: roundAmount(a.amount + b.amount), unit: a.unit }
  else {
    const dimA = unitA === null ? undefined : DIMENSIONS[unitA]
    const dimB = unitB === null ? undefined : DIMENSIONS[unitB]
    if (!dimA || !dimB || dimA.base !== dimB.base) return null
    sum = { amount: roundAmount(a.amount * dimA.factor + b.amount * dimB.factor), unit: dimA.base }
  }
  // Like the backend: a sum the column can't hold stays a separate line.
  return fitsAmount(sum.amount) ? sum : null
}

// The sum of what recipes brought to an item; both null if one is unknown or they don't add up.
export const totalQuantity = (parts: Quantity[]): Quantity =>
  parts.length === 0
    ? { amount: null, unit: null }
    : parts.reduce((a, b) => mergedQuantity(a, b) ?? { amount: null, unit: null })

// What is left of `whole` without `part`, possibly 0 or less; null if that can't be told.
export function remainingQuantity(whole: Quantity, part: Quantity): { amount: number; unit: string | null } | null {
  if (whole.amount === null || part.amount === null) return null
  const base = (q: Quantity) => (q.unit === null ? undefined : DIMENSIONS[q.unit.toLowerCase()])
  const [a, b] = [base(whole), base(part)]
  const same = (whole.unit?.toLowerCase() ?? null) === (part.unit?.toLowerCase() ?? null)
  if (!same && (!a || !b || a.base !== b.base)) return null
  const rest = same ? whole.amount - part.amount : whole.amount * a!.factor - part.amount * b!.factor
  // A half goes down, as in the backend: adding the part rounded that half up.
  return { amount: Math.ceil(rest * 1000 - 0.5005) / 1000, unit: same ? whole.unit : a!.base }
}

// What is left of an item once a recipe with the share `removed` goes, or null if the item goes with it. `others`: the
// shares of its other recipes.
export function withoutShare(
  { amount, unit }: Quantity,
  manual: boolean,
  removed: Quantity,
  others: Quantity[],
): Quantity | null {
  const item = { amount, unit }
  if (others.length === 0 && !manual) return null
  const rest = remainingQuantity(item, removed)
  if (!rest || (rest.amount > 0 && !fitsAmount(rest.amount))) return item
  if (rest.amount > 0) return rest
  // Bought less than planned: what the others need, if that is known.
  if (others.length === 0) return null
  const needed = totalQuantity(others)
  return needed.amount === null ? item : needed
}

// The amount stays unrounded for the merge, as in the backend: 200 g + 1/3 kg = 533.333 g.
export function checkedItemInput(input: ShoppingItemInput) {
  if (input.mealPlanEntryId !== undefined && input.recipeId === undefined)
    throw shoppingUnprocessable("items.mealPlanEntryId needs the entry's recipeId")
  return {
    name: checkedName(input.name, SHOPPING_ITEM_NAME_MAX),
    ingredientId: input.ingredientId ?? null,
    amount: checkedAmount(input.amount),
    unit: checkedOptional('unit', input.unit, SHOPPING_UNIT_MAX),
    note: checkedOptional('note', input.note, SHOPPING_NOTE_MAX),
  }
}

// The checked fields of a patch, without `checked`, `category` and `position`, which the caller applies itself.
export function checkedItemPatch(patch: ShoppingItemPatch) {
  if (patch.category && !isIngredientCategory(patch.category)) throw shoppingUnprocessable('category: unknown category')
  return {
    ...(patch.name !== undefined && { name: checkedName(patch.name, SHOPPING_ITEM_NAME_MAX) }),
    ...(patch.amount !== undefined && {
      amount: patch.amount === null ? null : roundAmount(checkedAmount(patch.amount) as number),
    }),
    ...(patch.unit !== undefined && { unit: checkedOptional('unit', patch.unit, SHOPPING_UNIT_MAX) }),
    ...(patch.note !== undefined && { note: checkedOptional('note', patch.note, SHOPPING_NOTE_MAX) }),
  }
}
