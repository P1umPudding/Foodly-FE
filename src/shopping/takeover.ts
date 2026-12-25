// Ingredients of recipes and plan entries as items of a shopping list (#826): the amounts for the chosen size, what
// counts as pantry, and what the server accepts. One item it refuses (422) would drop the whole batch, so everything
// is cut to its limits here.
import type { Ingredient, MealPlanEntryId, Recipe, RecipeIngredient, ShoppingItemInput, Tag } from '../api/protocol'
import { SHOPPING_ITEM_NAME_MAX, SHOPPING_NOTE_MAX, SHOPPING_UNIT_MAX, fitsAmount, roundAmount } from '../api/shopping'
import { amountUpper, hasPortions } from '../api/views'
import { plainTagText } from '../lib/tagTokens'

export type TakeoverSource = {
  recipe: Pick<Recipe, 'id' | 'name' | 'sections'>
  factor: number
  /** The plan entry behind it, with the day to show. */
  entry?: { id: MealPlanEntryId; day: string }
}
export type TakeoverRow = { key: string; input: ShoppingItemInput; pantry: boolean }
export type TakeoverGroup = { key: string; title: string; day: string | null; rows: TakeoverRow[] }

type ById<T> = Record<string | number, T>

// Without servings or without a portion count nothing is scaled.
export function servingsFactor(servings: number | null, sizeNumber: number | null): number {
  return servings !== null && hasPortions(sizeNumber) && sizeNumber !== null ? servings / sizeNumber : 1
}

// The factor was chosen on the size the recipe list showed (`shown`); if someone changed the recipe since, the chosen
// servings count, not their share of the old size. Without servings on both sides there is nothing to carry over.
export function chosenFactor(factor: number, shown: number | null, now: number | null): number {
  if (shown === now) return factor
  if (hasPortions(shown) !== hasPortions(now)) return 1
  return hasPortions(shown) && shown !== null ? servingsFactor(factor * shown, now) : factor
}

// In characters like the backend, so an emoji is never cut in half.
export const cut = (text: string, max: number) => [...text.trim()].slice(0, max).join('').trim()

const BASICS = '(?:salz|pfeffer|wasser)'
// „Salz“, and free text like „Salz und Pfeffer“ or „Salz, Pfeffer“.
const ONLY_BASICS = new RegExp(`^${BASICS}(?:\\s*(?:,|&|\\+|/|und)\\s*${BASICS})*$`, 'i')

// Butter, margarine, ghee and lard are bought for a recipe; of the fats only the oils stand in the cupboard.
export function isPantry(name: string, entry: Pick<Ingredient, 'category'> | undefined): boolean {
  return (
    entry?.category === 'gewuerze' || (entry?.category === 'oele_fette' && /öl/i.test(name)) || ONLY_BASICS.test(name)
  )
}

function toInput(
  line: RecipeIngredient,
  factor: number,
  catalog: ById<Ingredient>,
  tags: ById<Tag>,
): Omit<TakeoverRow, 'key'> | null {
  const text = plainTagText(line.text ?? '', tags).trim()
  const entry = line.ingredient ? catalog[line.ingredient.id] : undefined
  const name = line.ingredient ? (entry?.name ?? line.ingredient.name) : text
  // A row the editor kept without a name.
  if (name.trim() === '') return null

  // Of a range the upper end, so it is enough.
  const upper = amountUpper(line.amount)
  const amount = upper === null ? null : roundAmount(upper * factor)
  const note = [
    line.amountPrefix,
    // „etwas“ can't be counted, but it can be read.
    upper === null ? line.amount : null,
    line.ingredient ? text : null,
  ]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(', ')
  const unit = cut(line.unit ?? '', SHOPPING_UNIT_MAX)
  return {
    pantry: isPantry(name.trim(), entry),
    input: {
      name: cut(name, SHOPPING_ITEM_NAME_MAX),
      ...(line.ingredient && { ingredientId: line.ingredient.id }),
      ...(amount !== null && fitsAmount(amount) && { amount }),
      ...(unit && { unit }),
      ...(note && { note: cut(note, SHOPPING_NOTE_MAX) }),
    },
  }
}

export function takeoverGroups(sources: TakeoverSource[], catalog: ById<Ingredient>, tags: ById<Tag>): TakeoverGroup[] {
  return sources
    .map(({ recipe, factor, entry }, index) => ({
      key: `${index}-${recipe.id}`,
      title: recipe.name,
      day: entry?.day ?? null,
      rows: recipe.sections
        .flatMap((section) => section.ingredients)
        .flatMap((line, at): TakeoverRow[] => {
          const row = toInput(line, factor, catalog, tags)
          if (!row) return []
          // A recipe created offline has no server id yet.
          const input = {
            ...row.input,
            ...(recipe.id > 0 && { recipeId: recipe.id }),
            ...(entry && { mealPlanEntryId: entry.id }),
          }
          return [{ ...row, input, key: `${index}-${at}` }]
        }),
    }))
    .filter((group) => group.rows.length > 0)
}
