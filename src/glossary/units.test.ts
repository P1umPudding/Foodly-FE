import { describe, expect, it } from 'vitest'
import { abbreviationsFor, findAbbreviation, normalizeUnit, unitsOf } from './units'
import { formatGrams, quantitiesOf, searchQuantities } from './quantities'
import { ingredient } from '../test/ingredients'
import type { Recipe } from '../api/protocol'

function recipe(units: Array<string | null>): Pick<Recipe, 'sections'> {
  return {
    sections: [
      {
        id: 1,
        name: null,
        steps: [],
        ingredients: units.map((unit, i) => ({
          id: i,
          ingredient: null,
          text: 'x',
          amount: '1',
          amountPrefix: null,
          displayName: null,
          unit,
        })),
      },
    ],
  }
}

describe('normalizeUnit / findAbbreviation', () => {
  it.each(['EL', 'El.', 'el', ' Esslöffel ', 'Essl.'])('maps „%s“ to EL', (unit) => {
    expect(findAbbreviation(unit)?.abbr).toBe('EL')
  })

  it('maps the long forms used in recipes', () => {
    expect(findAbbreviation('Prise')?.abbr).toBe('Pr.')
    expect(findAbbreviation('Päckchen')?.abbr).toBe('Pck.')
    expect(findAbbreviation('Stück')?.abbr).toBe('St.')
  })

  it('knows nothing about unknown or empty units', () => {
    expect(findAbbreviation('Handvoll')).toBeUndefined()
    expect(findAbbreviation(null)).toBeUndefined()
    expect(findAbbreviation('')).toBeUndefined()
  })

  it('drops only one trailing dot', () => {
    expect(normalizeUnit('Msp.')).toBe('msp')
  })
})

describe('abbreviationsFor', () => {
  it('lists exactly the units that occur, once each, in glossary order', () => {
    const units = [...unitsOf(recipe(['TL', 'g', null, 'Prise'])), ...unitsOf(recipe(['EL', 'g', 'Handvoll']))]
    expect(abbreviationsFor(units).map((a) => a.abbr)).toEqual(['EL', 'TL', 'Pr.', 'g'])
  })

  it('is empty without units', () => {
    expect(abbreviationsFor(unitsOf(recipe([null])))).toEqual([])
    expect(unitsOf({ sections: [] })).toEqual([])
  })
})

const catalog = [
  ingredient(1, 'Zucker', { densityGPerMl: 0.85, unitWeights: [{ unit: 'el', grams: 12 }] }),
  ingredient(2, 'Puderzucker', { densityGPerMl: 0.56 }),
  ingredient(3, 'Backpulver', { unitWeights: [{ unit: 'pck', grams: 15 }] }),
  ingredient(4, 'Toast', { unitWeights: [{ unit: 'scheibe', grams: 25 }] }),
  ingredient(5, 'Pfeffer'),
]
const rows = quantitiesOf(catalog)
const shown = (hits: ReturnType<typeof quantitiesOf>) => hits.map((q) => `${q.unit} ${q.ingredient} ${q.grams}`)

describe('quantitiesOf', () => {
  it('takes the unit weights and adds EL and TL through the density, by name', () => {
    expect(rows.map((q) => `${q.unit} ${q.ingredient} ${Math.round(q.grams * 100) / 100}`)).toEqual([
      'Pck. Backpulver 15',
      'EL Puderzucker 8.4',
      'TL Puderzucker 2.8',
      'Scheibe Toast 25',
      'EL Zucker 12',
      'TL Zucker 4.25',
    ])
  })
})

describe('searchQuantities', () => {
  it('finds by ingredient, ignoring case', () => {
    expect(shown(searchQuantities(rows, 'zucker')).map((r) => r.split(' ').slice(0, 2).join(' '))).toEqual([
      'EL Puderzucker',
      'TL Puderzucker',
      'EL Zucker',
      'TL Zucker',
    ])
  })

  it('finds by unit in any spelling', () => {
    expect(searchQuantities(rows, 'el').map((q) => q.ingredient)).toEqual(['Puderzucker', 'Zucker'])
    expect(searchQuantities(rows, 'Päckchen').map((q) => q.ingredient)).toEqual(['Backpulver'])
    expect(searchQuantities(rows, 'scheiben').map((q) => q.ingredient)).toEqual(['Toast'])
  })

  it('returns everything for an empty query and nothing for a miss', () => {
    expect(searchQuantities(rows, '  ')).toHaveLength(rows.length)
    expect(searchQuantities(rows, 'xyz')).toEqual([])
  })

  it('formats grams in German notation, one decimal at most', () => {
    expect(formatGrams(12)).toBe('≈ 12 g')
    expect(formatGrams(0.5)).toBe('≈ 0,5 g')
    expect(formatGrams(2.8000000000000003)).toBe('≈ 2,8 g')
  })
})
