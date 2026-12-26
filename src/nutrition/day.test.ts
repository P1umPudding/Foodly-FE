import { describe, expect, it } from 'vitest'
import { dayNutrition, dayRecipeIds, formatKcal, gapsHint, type DayRecipe } from './day'
import { ingredient } from '../test/ingredients'
import type { CatalogById } from './compute'
import type { MealPlanEntry, Recipe, RecipeId } from '../api/protocol'

let nextId = 1
const entry = (over: Partial<MealPlanEntry>): MealPlanEntry => ({
  id: nextId++,
  groupId: null,
  date: '2026-12-21',
  slotId: 3,
  meal: 'dinner',
  position: 0,
  servings: null,
  text: null,
  createdBy: 1,
  recipe: null,
  ...over,
})
const planned = (id: RecipeId, name: string, servings: number | null) =>
  entry({ recipe: { id, name, mainImage: null }, servings })

const recipe = (id: RecipeId, over: Partial<Recipe>) =>
  ({ id, name: `R${id}`, sizeNumber: 4, sections: [], nutrition: null, ...over }) as Recipe

// A: 500 kcal per portion (4 portions), B: 300 kcal per portion (2), C: no portion count, 2000 kcal for the whole cake.
const A = recipe(1, { nutrition: { kcal: 500, fat: 10, carbs: 60, protein: 20 } })
const B = recipe(2, { sizeNumber: 2, nutrition: { kcal: 300, fat: 5, carbs: 30, protein: 10, sugar: 4 } })
const C = recipe(3, { sizeNumber: null, nutrition: { kcal: 2000, fat: 100, carbs: 220, protein: 30 } })
const catalog: CatalogById = {
  7: ingredient(7, 'Mehl', {
    nutritionPer100g: {
      kcal: 350,
      fat: 1,
      saturatedFat: null,
      carbs: 72,
      sugar: null,
      protein: 10,
      fiber: null,
      salt: null,
    },
  }),
}
// Computed from the catalog: 200 g Mehl (700 kcal) for 2 portions, plus a free-text line without values.
const D = recipe(4, {
  sizeNumber: 2,
  sections: [
    {
      id: 1,
      name: null,
      steps: [],
      ingredients: [
        {
          id: 1,
          ingredient: { id: 7, name: 'Mehl' },
          text: null,
          amount: '200',
          amountPrefix: null,
          displayName: null,
          unit: 'g',
        },
        { id: 2, ingredient: null, text: 'Liebe', amount: null, amountPrefix: null, displayName: null, unit: null },
      ],
    },
  ],
})
// Nothing countable at all.
const E = recipe(5, {
  sections: [
    {
      id: 2,
      name: null,
      steps: [],
      ingredients: [
        { id: 3, ingredient: null, text: 'Wasser', amount: '1', amountPrefix: null, displayName: null, unit: 'l' },
      ],
    },
  ],
})

const ready =
  (...recipes: Recipe[]) =>
  (id: RecipeId): DayRecipe => {
    const found = recipes.find((r) => r.id === id)
    return found ? { status: 'ready', recipe: found } : { status: 'error' }
  }

describe('dayNutrition', () => {
  it('sums one portion per entry per person, and each entry’s servings in total', () => {
    const sum = dayNutrition([planned(1, 'A', 2), planned(2, 'B', 4)], ready(A, B), {})
    expect(sum.perPerson).toMatchObject({ kcal: 800, fat: 15, carbs: 90, protein: 30, sugar: 4 })
    expect(sum.total).toMatchObject({ kcal: 2 * 500 + 4 * 300, fat: 2 * 10 + 4 * 5 })
    expect(sum.keys).toEqual(['kcal', 'fat', 'carbs', 'sugar', 'protein'])
    expect(sum).toMatchObject({ counted: 2, gaps: [], partial: false, pending: false })
  })

  it('counts the same recipe twice when it is planned twice', () => {
    const sum = dayNutrition([planned(1, 'A', 1), planned(1, 'A', 3)], ready(A), {})
    expect(sum.perPerson?.kcal).toBe(1000)
    expect(sum.total.kcal).toBe(2000)
  })

  it('adds a recipe without a portion count to the total only, whole, and names it', () => {
    const sum = dayNutrition([planned(1, 'A', 2), planned(3, 'Kuchen', null)], ready(A, C), {})
    expect(sum.perPerson?.kcal).toBe(500)
    expect(sum.total.kcal).toBe(1000 + 2000)
    expect(sum.gaps).toEqual([{ name: 'Kuchen', reason: 'noPortions' }])
    expect(dayNutrition([planned(3, 'Kuchen', null)], ready(C), {}).perPerson).toBeNull()
  })

  it('leaves out free text, „Kein Zugriff“, unloaded recipes and recipes without values, naming each', () => {
    const entries = [
      planned(1, 'A', 2),
      entry({ text: 'Pizza vom Italiener' }),
      entry({ recipe: { id: 9, name: null, mainImage: null } }),
      planned(8, 'Suppe', 2),
      planned(5, 'Wasser pur', 2),
    ]
    const sum = dayNutrition(entries, ready(A, E), catalog)
    expect(sum.total.kcal).toBe(1000)
    expect(sum.counted).toBe(1)
    expect(gapsHint(sum.gaps)).toBe(
      'Ohne: Pizza vom Italiener, Kein Zugriff, Suppe (nicht geladen), Wasser pur (keine Nährwerte)',
    )
  })

  it('uses the recipe’s own values before the estimate, and flags a partial estimate', () => {
    const sum = dayNutrition([planned(4, 'Brot', 2)], ready(D), catalog)
    expect(sum.perPerson?.kcal).toBe(350)
    expect(sum.total.kcal).toBe(700)
    expect(sum.partial).toBe(true)
    // Own values win: the catalog is not asked.
    const own = recipe(4, { ...D, nutrition: { kcal: 100, fat: 1, carbs: 1, protein: 1 } })
    expect(dayNutrition([planned(4, 'Brot', 2)], ready(own), catalog)).toMatchObject({
      perPerson: { kcal: 100 },
      partial: false,
    })
  })

  it('waits for loading recipes, and treats an estimate as not loaded when the catalog failed', () => {
    expect(dayNutrition([planned(1, 'A', 2)], () => ({ status: 'loading' }), {}).pending).toBe(true)
    const sum = dayNutrition([planned(4, 'Brot', 2), planned(1, 'A', 2)], ready(D, A), catalog, true)
    expect(sum.total.kcal).toBe(1000)
    expect(sum.gaps).toEqual([{ name: 'Brot', reason: 'notLoaded' }])
  })
})

describe('helpers', () => {
  it('lists each visible recipe once', () => {
    expect(
      dayRecipeIds([
        planned(1, 'A', 1),
        planned(1, 'A', 2),
        entry({ text: 'x' }),
        entry({ recipe: { id: 9, name: null, mainImage: null } }),
      ]),
    ).toEqual([1])
  })

  it('writes kcal with a thousands dot', () => {
    expect(formatKcal(1850.4)).toBe('1.850 kcal')
    expect(formatKcal(12345)).toBe('12.345 kcal')
    expect(formatKcal(980)).toBe('980 kcal')
  })

  it('has no hint without gaps', () => {
    expect(gapsHint([])).toBeNull()
  })
})
