import { describe, expect, it } from 'vitest'
import { abbreviationsFor, findAbbreviation, normalizeUnit, unitsOf } from './units'
import { formatGrams, searchQuantities } from './quantities'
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

describe('searchQuantities', () => {
  it('finds by ingredient, ignoring case', () => {
    const hits = searchQuantities('zucker')
    expect(hits.map((q) => `${q.unit} ${q.ingredient}`)).toEqual(['EL Zucker', 'TL Zucker', 'EL Puderzucker'])
  })

  it('finds by unit', () => {
    const hits = searchQuantities('tasse')
    expect(hits.map((q) => q.ingredient)).toEqual(['Mehl', 'Reis'])
  })

  it('returns everything for an empty query and nothing for a miss', () => {
    expect(searchQuantities('  ').length).toBeGreaterThanOrEqual(20)
    expect(searchQuantities('xyz')).toEqual([])
  })

  it('formats grams in German notation', () => {
    expect(formatGrams(12)).toBe('≈ 12 g')
    expect(formatGrams(0.5)).toBe('≈ 0,5 g')
  })
})
