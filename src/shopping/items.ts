// Pure helpers of one list's items: the sections by supermarket area, the recipes behind them, and the typed amount.
import type { IngredientCategory, ShoppingItem, ShoppingList } from '../api/protocol'
import { amountValues } from '../api/views'
import {
  INGREDIENT_CATEGORIES,
  INGREDIENT_CATEGORY_LABELS,
  isIngredientCategory,
} from '../catalog/ingredientCategories'

export type ItemSection = { category: IngredientCategory; label: string; items: ShoppingItem[] }

// The list's order of the areas, every category exactly once: the catalog's for a copy without one, and categories the
// stored order lacks come last.
export function categoryOrder(list: Pick<ShoppingList, 'categoryOrder'>): IngredientCategory[] {
  const own = (list.categoryOrder ?? []).filter(isIngredientCategory)
  return [...new Set([...own, ...INGREDIENT_CATEGORIES])]
}

// A category added to the catalog later must not make its items vanish.
export const areaOf = ({ category }: Pick<ShoppingItem, 'category'>): IngredientCategory =>
  isIngredientCategory(category) ? category : 'sonstiges'

// The open items by area in the list's order, without empty areas; the ticked ones apart.
export function sectionItems({ items, ...list }: Pick<ShoppingList, 'categoryOrder' | 'items'>): {
  open: ItemSection[]
  done: ShoppingItem[]
} {
  const open = items.filter((i) => !i.checked)
  return {
    open: categoryOrder(list)
      .map((category) => ({
        category,
        label: INGREDIENT_CATEGORY_LABELS[category],
        items: open.filter((i) => areaOf(i) === category),
      }))
      .filter((s) => s.items.length > 0),
    done: items.filter((i) => i.checked),
  }
}

// „für A, B“: a recipe planned twice counts once; one the user can't see (`recipeName` null) is left out.
export function sourceNames(item: ShoppingItem): string[] {
  const names = new Map(item.sources.map((s) => [s.recipeId, s.recipeName]))
  return [...names.values()].filter((name): name is string => name !== null)
}

export const recipeCount = (items: ShoppingItem[]): number =>
  new Set(items.flatMap((i) => i.sources.map((s) => s.recipeId))).size

const formatAmount = (amount: number) => amount.toLocaleString('de-DE', { maximumFractionDigits: 3 })

export const itemQuantity = ({ amount, unit }: Pick<ShoppingItem, 'amount' | 'unit'>): string =>
  [amount === null ? null : formatAmount(amount), unit].filter(Boolean).join(' ')

// The amount as the field shows it; without the thousands dot, which nobody types.
export const amountInput = (amount: number | null): string =>
  amount === null ? '' : amount.toLocaleString('de-DE', { maximumFractionDigits: 3, useGrouping: false })

// What was typed as the number to send: „1,5“ and „1/2“ like in a recipe, but no range. Empty is null (no amount).
export function parseAmountInput(text: string): number | null | 'invalid' {
  if (text.trim() === '') return null
  const values = amountValues(text)
  if (values?.length !== 1) return 'invalid'
  const amount = Math.round(values[0] * 1000) / 1000
  return amount > 0 && amount < 1e9 ? amount : 'invalid'
}
