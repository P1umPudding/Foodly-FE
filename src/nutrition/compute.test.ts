import { describe, expect, it } from 'vitest'
import {
  computeNutrition,
  formatNutrient,
  NUTRIENT_ORDER,
  NUTRIENT_PARENT,
  missingCount,
  nutrientLine,
  nutritionView,
  type CatalogById,
} from './compute'
import { ingredient } from '../test/ingredients'
import type { Recipe, RecipeIngredient } from '../api/protocol'

const nutrition = (
  kcal: number,
  fat: number,
  carbs: number,
  protein: number,
  salt: number | null = null,
  saturatedFat: number | null = null,
) => ({
  kcal,
  fat,
  saturatedFat,
  carbs,
  protein,
  salt,
  sugar: null,
  fiber: null,
})
const catalog: CatalogById = {
  1: ingredient(1, 'Mehl (Type 405)', { nutritionPer100g: nutrition(348, 1, 72, 10, 0.25), densityGPerMl: 0.53 }),
  2: ingredient(2, 'Ei', {
    plural: 'Eier',
    weightPlural: false,
    pieceWeightG: 55,
    nutritionPer100g: nutrition(143, 9.5, 0.7, 12.6, 0.35),
  }),
  3: ingredient(3, 'Salz', { nutritionPer100g: nutrition(0, 0, 0, 0, 100), unitWeights: [{ unit: 'pr', grams: 0.5 }] }),
  // Known, but no conversion for "Päckchen" and no values.
  4: ingredient(4, 'Vanillezucker'),
}

let nextId = 1
function line(id: number | null, amount: string | null, unit: string | null, text: string | null = null) {
  return {
    id: nextId++,
    ingredient: id === null ? null : { id, name: catalog[id]?.name ?? 'Alt' },
    text,
    amount,
    amountPrefix: null,
    displayName: null,
    unit,
  } satisfies RecipeIngredient
}

// 200 g Mehl + 2 Eier (55 g each) + 1 Prise Salz, plus two lines that can't be counted.
const fixture: Pick<Recipe, 'sections' | 'sizeNumber' | 'nutrition'> = {
  sizeNumber: 2,
  nutrition: null,
  sections: [
    {
      id: 1,
      name: null,
      steps: [],
      ingredients: [
        line(1, '200', 'g'),
        line(2, '2', null),
        line(3, '1', 'Prise'),
        line(4, '1', 'Päckchen'),
        line(null, null, null, 'etwas {!Vegan~fluent:1f331} Liebe'),
        line(4, '1', 'Päckchen'),
      ],
    },
  ],
}

describe('computeNutrition', () => {
  it('sums the catalog values per 100 g through toGrams (AC1)', () => {
    const { base, counted } = computeNutrition(fixture, catalog)
    expect(counted).toBe(3)
    expect(base.kcal).toBeCloseTo(696 + 157.3, 5)
    expect(base.protein).toBeCloseTo(20 + 13.86, 5)
    expect(base.salt).toBeCloseTo(0.5 + 0.385 + 0.5, 5)
  })

  it('lists the lines it left out once, without tag braces, tags by their name (AC3, #766)', () => {
    expect(computeNutrition(fixture, catalog).missing).toEqual({
      unconvertible: [],
      freeText: ['etwas Vegan Liebe'],
      noAmount: [],
      noValues: ['Vanillezucker'],
    })
  })

  it('leaves out lines whose entry is missing from the catalog, or whose unit has no conversion', () => {
    const recipe = { sections: [{ ...fixture.sections[0], ingredients: [line(99, '1', null), line(1, '1', 'Bund')] }] }
    expect(computeNutrition(recipe, catalog)).toMatchObject({
      counted: 0,
      missing: { noValues: ['Alt'], unconvertible: [{ name: 'Mehl (Type 405)', quantity: expect.any(String) }] },
    })
  })

  it('counts a single unknown value as 0 without leaving the line out', () => {
    const partial = {
      ...catalog,
      5: ingredient(5, 'Quark', { pieceWeightG: 100, nutritionPer100g: nutrition(70, 0.2, 4, 12) }),
    }
    const recipe = { sections: [{ ...fixture.sections[0], ingredients: [line(5, '1', null)] }] }
    expect(computeNutrition(recipe, partial)).toMatchObject({
      counted: 1,
      missing: { unconvertible: [], freeText: [], noAmount: [], noValues: [] },
      base: { kcal: 70, salt: 0 },
    })
  })

  it('sorts the left-out lines by cause, the unconvertible one with its quantity as written (#616)', () => {
    const cat: CatalogById = {
      ...catalog,
      5: ingredient(5, 'Frühlingszwiebel', { nutritionPer100g: nutrition(30, 0, 5, 2) }),
      6: ingredient(6, 'Pfeffer', { nutritionPer100g: nutrition(250, 3, 40, 10) }),
    }
    const recipe = {
      sections: [
        {
          id: 1,
          name: null,
          steps: [],
          ingredients: [
            line(5, '4', 'Stangen'),
            line(null, null, null, 'Gemüsebrühe'),
            line(6, null, null),
            line(4, '1', 'Päckchen'),
            line(5, '4', 'Stangen'),
          ],
        },
      ],
    }
    const { missing } = computeNutrition(recipe, cat)
    expect(missing).toEqual({
      unconvertible: [{ name: 'Frühlingszwiebel', quantity: '4 Stangen' }],
      freeText: ['Gemüsebrühe'],
      noAmount: ['Pfeffer'],
      noValues: ['Vanillezucker'],
    })
    expect(missingCount(missing)).toBe(4)
  })

  it('counts a Stange as a piece: 4 Stangen of an entry with a piece weight, its own Stange weight first (#616)', () => {
    const stalk = ingredient(5, 'Frühlingszwiebel', { pieceWeightG: 15, nutritionPer100g: nutrition(100, 0, 0, 0) })
    const own = ingredient(5, 'Frühlingszwiebel', {
      pieceWeightG: 15,
      unitWeights: [{ unit: 'Stange', grams: 20 }],
      nutritionPer100g: nutrition(100, 0, 0, 0),
    })
    const leek = ingredient(5, 'Lauch', { nutritionPer100g: nutrition(100, 0, 0, 0) })
    const recipe = (id: number) => ({
      sections: [{ id: 1, name: null, steps: [], ingredients: [line(id, '4', 'Stangen')] }],
    })
    expect(computeNutrition(recipe(5), { 5: stalk }).base.kcal).toBe(60)
    expect(computeNutrition(recipe(5), { 5: own }).base.kcal).toBe(80)
    const unknown = computeNutrition(recipe(5), { 5: leek })
    expect(unknown.counted).toBe(0)
    expect(unknown.missing.unconvertible).toEqual([{ name: 'Lauch', quantity: '4 Stangen' }])
  })

  it('converts volume through the density', () => {
    const recipe = { sections: [{ ...fixture.sections[0], ingredients: [line(1, '2', 'EL')] }] }
    // 2 × 15 ml × 0.53 g/ml = 15.9 g
    expect(computeNutrition(recipe, catalog).base.kcal).toBeCloseTo(348 * 0.159, 5)
  })
})

describe('an alias as the shown name (#608)', () => {
  it('counts as its entry, and where a line is named the catalog name follows', () => {
    const flour = { ...line(1, '100', 'g'), displayName: 'Mehl' }
    const counted = computeNutrition({ sections: [{ id: 1, name: null, steps: [], ingredients: [flour] }] }, catalog)
    expect(counted.base.kcal).toBe(348)

    const bare = { ...line(1, null, null), displayName: 'Mehl' }
    const { missing } = computeNutrition({ sections: [{ id: 1, name: null, steps: [], ingredients: [bare] }] }, catalog)
    expect(missing.noAmount).toEqual(['Mehl · Mehl (Type 405)'])

    const ingredients = [bare, line(1, null, null)]
    const twice = computeNutrition({ sections: [{ id: 1, name: null, steps: [], ingredients }] }, catalog).missing
    expect(missingCount(twice)).toBe(1)
  })
})

describe('nutritionView', () => {
  it('doubles the totals but keeps per portion when the portions double (AC2)', () => {
    const one = nutritionView(fixture, 1, catalog)
    const two = nutritionView(fixture, 2, catalog)
    expect(two.total.kcal).toBeCloseTo(one.total.kcal! * 2, 5)
    expect(two.perPortion!.kcal).toBeCloseTo(one.perPortion!.kcal!, 5)
    expect(one.perPortion!.kcal).toBeCloseTo((696 + 157.3) / 2, 5)
  })

  it('shows only totals without a portion count', () => {
    const view = nutritionView({ ...fixture, sizeNumber: null }, 1.5, catalog)
    expect(view.perPortion).toBeNull()
    expect(view.total.kcal).toBeCloseTo((696 + 157.3) * 1.5, 5)
  })

  it('prefers the values the recipe brings and scales them', () => {
    const view = nutritionView(
      { ...fixture, nutrition: { kcal: 500, fat: 20, carbs: 60, protein: 15, salt: 0 } },
      2,
      catalog,
    )
    expect(view.source).toBe('recipe')
    expect(view.perPortion).toEqual({ kcal: 500, fat: 20, carbs: 60, protein: 15, salt: 0 })
    expect(view.total.kcal).toBe(2000)
    expect(view.keys).toEqual(['kcal', 'fat', 'carbs', 'protein', 'salt'])
  })
})

describe('formatNutrient', () => {
  it('rounds kcal whole and grams to one decimal with a comma', () => {
    expect(formatNutrient('kcal', 426.6)).toBe('427 kcal')
    expect(formatNutrient('fat', 6.24)).toBe('6,2 g')
  })

  it('carries no „≈“ (the estimate is said once beside the values, #617)', () => {
    expect(formatNutrient('kcal', 426.6)).toBe('427 kcal')
    expect(formatNutrient('salt', 0.25)).toBe('0,3 g')
  })
})

describe('table order (#617)', () => {
  it('follows the EU label, a „davon“ row right behind its parent', () => {
    expect(NUTRIENT_ORDER).toEqual(['kcal', 'fat', 'saturatedFat', 'carbs', 'sugar', 'fiber', 'protein', 'salt'])
    expect(NUTRIENT_PARENT).toEqual({ saturatedFat: 'fat', sugar: 'carbs' })
    expect(NUTRIENT_ORDER.indexOf('sugar')).toBe(NUTRIENT_ORDER.indexOf('carbs') + 1)
  })

  it('shows the optional rows in that order', () => {
    const view = nutritionView(
      {
        ...fixture,
        nutrition: { kcal: 1, fat: 1, saturatedFat: 1, carbs: 1, protein: 1, salt: 1, sugar: 1, fiber: 1 },
      },
      1,
      catalog,
    )
    expect(view.keys).toEqual(NUTRIENT_ORDER)
  })
})

describe('saturated fat (#619)', () => {
  const cat: CatalogById = {
    1: ingredient(1, 'Butter', { nutritionPer100g: nutrition(740, 82, 0.6, 0.7, 0.02, 52) }),
    2: ingredient(2, 'Mehl', { nutritionPer100g: nutrition(348, 1, 72, 10) }),
  }
  const lines = (...parts: [number, string][]) => ({
    sections: [
      {
        id: 1,
        name: null,
        steps: [],
        ingredients: parts.map(([id, amount]) => ({
          id,
          ingredient: { id, name: 'x' },
          text: null,
          amount,
          amountPrefix: null,
          displayName: null,
          unit: 'g',
        })),
      },
    ],
  })

  it('sums like fat; an entry without a value counts 0', () => {
    const { base } = computeNutrition(lines([1, '100'], [2, '200']), cat)
    expect(base.fat).toBeCloseTo(84)
    expect(base.saturatedFat).toBeCloseTo(52)
  })

  it('sits right behind its fat, indented, and shows only with a value', () => {
    expect(NUTRIENT_PARENT.saturatedFat).toBe('fat')
    expect(NUTRIENT_ORDER.indexOf('saturatedFat')).toBe(NUTRIENT_ORDER.indexOf('fat') + 1)
    const withIt = nutritionView({ ...lines([1, '100']), sizeNumber: 1, nutrition: null }, 1, cat)
    expect(withIt.keys).toContain('saturatedFat')
    const without = nutritionView({ ...lines([2, '100']), sizeNumber: 1, nutrition: null }, 1, cat)
    expect(without.keys).not.toContain('saturatedFat')
  })
})

describe('nutrientLine (#514)', () => {
  const per100g = { kcal: 300, fat: 30, saturatedFat: null, carbs: 3, sugar: 0, protein: null, fiber: null, salt: 0.1 }

  it('scales to the grams and leaves unknown values out instead of showing 0', () => {
    expect(nutrientLine(per100g, 200)).toBe('600 kcal · 60 g Fett · 6 g Kohlenhydrate · 0,2 g Salz')
  })

  it('leaves out an optional value that rounds to 0 for a small amount', () => {
    expect(nutrientLine(per100g, 10)).toBe('30 kcal · 3 g Fett · 0,3 g Kohlenhydrate')
  })

  it('is per 100 g by default', () => {
    expect(nutrientLine(per100g)).toBe('300 kcal · 30 g Fett · 3 g Kohlenhydrate · 0,1 g Salz')
  })

  it('tells the saturated part with its fat, only once it rounds above 0 (#619)', () => {
    expect(nutrientLine({ ...per100g, saturatedFat: 12 }, 200)).toBe(
      '600 kcal · 60 g Fett (davon 24 g ges.) · 6 g Kohlenhydrate · 0,2 g Salz',
    )
    expect(nutrientLine({ ...per100g, saturatedFat: 0.001 }, 10)).toBe('30 kcal · 3 g Fett · 0,3 g Kohlenhydrate')
    expect(nutrientLine({ ...per100g, fat: null, saturatedFat: 12 })).toBe('300 kcal · 3 g Kohlenhydrate · 0,1 g Salz')
  })

  it('is null when nothing is known', () => {
    const none = {
      kcal: null,
      fat: null,
      saturatedFat: null,
      carbs: null,
      sugar: null,
      protein: null,
      fiber: null,
      salt: null,
    }
    expect(nutrientLine(none)).toBeNull()
  })
})
