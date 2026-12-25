// Pure helpers of one list's items: the sections by supermarket area, the recipes behind them, and the typed amount.
import type { IngredientCategory, RecipeId, ShoppingItem, ShoppingItemSource, ShoppingList } from '../api/protocol'
import { remainingQuantity, totalQuantity, type Quantity } from '../api/shopping'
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

// One line of the view by recipes (#887): what this recipe needs of the item, and the item's whole amount where that is
// another one.
export type ShareRow = { item: ShoppingItem; quantity: string; total: string | null }
// `recipeId` null: the collecting sections at the end.
export type RecipeSection = { key: string; recipeId: RecipeId | null; label: string; rows: ShareRow[] }

const shareOf = ({ amount = null, unit = null }: Partial<Quantity>): Quantity => ({ amount, unit })

function shareRow(item: ShoppingItem, share: Quantity | null, only: boolean): ShareRow {
  const all = itemQuantity(item)
  const quantity = share === null ? '' : itemQuantity(share)
  // Also in another unit: 500 g of 0,5 kg.
  const whole = quantity === all || (share !== null && remainingQuantity(item, share)?.amount === 0)
  if (only && whole) return { item, quantity, total: null }
  // „insgesamt“ needs a number: a unit alone („Prise“) is no total and stands for every recipe.
  if (item.amount === null) return { item, quantity: quantity || all, total: null }
  return { item, quantity: share?.amount == null ? '' : quantity, total: all }
}

// What went into the item by hand: the rest beside the recipes' shares, null if that can't be told.
function manualRest(item: ShoppingItem): Quantity | null {
  const rest = remainingQuantity(item, totalQuantity(item.sources.map(shareOf)))
  return rest && rest.amount > 0 ? rest : null
}

// The open items by recipe, alphabetically; an item needed for two recipes stands in both. Then those of recipes the
// user can't see, then what no recipe asked for. Within a section the areas' order.
export function recipeSections(list: Pick<ShoppingList, 'categoryOrder' | 'items'>): RecipeSection[] {
  const byRecipe = new Map<RecipeId, RecipeSection>()
  const hidden: ShareRow[] = []
  const other: ShareRow[] = []
  for (const item of sectionItems(list).open.flatMap((s) => s.items)) {
    const recipes = new Map<RecipeId, ShoppingItemSource[]>()
    for (const source of item.sources) recipes.set(source.recipeId, [...(recipes.get(source.recipeId) ?? []), source])
    const only = recipes.size === 1 && !item.manual
    const row = (sources: ShoppingItemSource[]) => shareRow(item, totalQuantity(sources.map(shareOf)), only)
    for (const [recipeId, sources] of recipes) {
      const label = sources[0].recipeName
      if (label === null) continue
      const section = byRecipe.get(recipeId) ?? { key: `${recipeId}`, recipeId, label, rows: [] }
      section.rows.push(row(sources))
      byRecipe.set(recipeId, section)
    }
    const unseen = item.sources.filter((s) => s.recipeName === null)
    if (unseen.length > 0) hidden.push(row(unseen))
    if (recipes.size === 0) other.push(shareRow(item, item, true))
    else if (item.manual) other.push(shareRow(item, manualRest(item), false))
  }
  // A tag in the name („{Vegan} Kuchen“) sorts like its text.
  const plain = (section: RecipeSection) => section.label.replace(/[{}]/g, '')
  return [
    ...[...byRecipe.values()].sort(
      (a, b) => plain(a).localeCompare(plain(b), 'de') || Number(a.recipeId) - Number(b.recipeId),
    ),
    ...(hidden.length > 0 ? [{ key: 'hidden', recipeId: null, label: 'Rezepte ohne Zugriff', rows: hidden }] : []),
    ...(other.length > 0 ? [{ key: 'other', recipeId: null, label: 'Ohne Rezept', rows: other }] : []),
  ]
}

export const hasRecipeItems = (items: ShoppingItem[]): boolean => items.some((i) => !i.checked && i.sources.length > 0)

// How many items keep their amount when the recipe goes (#888): shared ones whose share isn't known.
export const unknownShares = (items: ShoppingItem[], recipeId: RecipeId): number =>
  items.filter((item) => {
    const own = item.sources.filter((s) => s.recipeId === recipeId)
    const shared = item.manual || own.length < item.sources.length
    return (
      own.length > 0 &&
      shared &&
      item.amount !== null &&
      remainingQuantity(item, totalQuantity(own.map(shareOf))) === null
    )
  }).length
