import { describe, expect, it } from 'vitest'
import { computeNutrition, formatNutrient, gramsOf, findNutrients, nutritionView } from './compute'
import type { Recipe, RecipeIngredient } from '../api/protocol'

let nextId = 1
function line(name: string | null, amount: string | null, unit: string | null, text: string | null = null) {
  return {
    id: nextId++,
    ingredient: name === null ? null : { id: nextId++, name },
    text,
    amount,
    amountPrefix: null,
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
        line('Mehl (Type 405)', '200', 'g'),
        line('Eier', '2', null),
        line('Salz', '1', 'Prise'),
        line('Vanillezucker', '1', 'Päckchen'),
        line(null, null, null, 'etwas {Vegan} Liebe'),
        line('Vanillezucker', '1', 'Päckchen'),
      ],
    },
  ],
}

describe('computeNutrition', () => {
  it('sums the table values for a fixed recipe (AC1)', () => {
    const { base, counted } = computeNutrition(fixture)
    expect(counted).toBe(3)
    expect(base.kcal).toBeCloseTo(696 + 157.3, 5)
    expect(base.protein).toBeCloseTo(20 + 13.86, 5)
    expect(base.salt).toBeCloseTo(0.5 + 0.385, 5)
  })

  it('lists the lines it left out once, without tag braces (AC3)', () => {
    expect(computeNutrition(fixture).missing).toEqual(['Vanillezucker', 'etwas Vegan Liebe'])
  })
})

describe('gramsOf', () => {
  it('uses the quantity table through the nutrient aliases', () => {
    expect(gramsOf(line('Olivenöl', '2', 'EL'), findNutrients('Olivenöl')!)).toBe(20)
  })
  it('falls back to general spoon weights and converts metric units', () => {
    expect(gramsOf(line('Tomatenmark', '2', 'EL'), findNutrients('Tomatenmark')!)).toBe(30)
    expect(gramsOf(line('Milch', '0,5', 'l'), findNutrients('Milch')!)).toBe(500)
    expect(gramsOf(line('Knoblauchzehe', '2', 'Zehen'), findNutrients('Knoblauchzehe')!)).toBe(8)
  })
  it('uses piece weights for packets', () => {
    expect(gramsOf(line('Backpulver', '1', 'Päckchen'), findNutrients('Backpulver')!)).toBe(15)
  })
  it('gives up on units without a conversion and on missing amounts', () => {
    expect(gramsOf(line('Mehl', '1', 'Bund'), findNutrients('Mehl')!)).toBeNull()
    expect(gramsOf(line('Salz', null, null), findNutrients('Salz')!)).toBeNull()
  })
})

describe('nutritionView', () => {
  it('doubles the totals but keeps per portion when the portions double (AC2)', () => {
    const one = nutritionView(fixture, 1)
    const two = nutritionView(fixture, 2)
    expect(two.total.kcal).toBeCloseTo(one.total.kcal! * 2, 5)
    expect(two.perPortion!.kcal).toBeCloseTo(one.perPortion!.kcal!, 5)
    expect(one.perPortion!.kcal).toBeCloseTo((696 + 157.3) / 2, 5)
  })

  it('shows only totals without a portion count', () => {
    const view = nutritionView({ ...fixture, sizeNumber: null }, 1.5)
    expect(view.perPortion).toBeNull()
    expect(view.total.kcal).toBeCloseTo((696 + 157.3) * 1.5, 5)
  })

  it('prefers the values the recipe brings and scales them', () => {
    const view = nutritionView({ ...fixture, nutrition: { kcal: 500, fat: 20, carbs: 60, protein: 15, salt: 0 } }, 2)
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
})
