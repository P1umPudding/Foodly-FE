import { describe, expect, it } from 'vitest'
import { gramsPerUnit, toGrams } from './grams'
import { amountValue } from '../api/views'
import { ingredient } from '../test/ingredients'

const zucker = ingredient(1, 'Zucker', { densityGPerMl: 0.85, unitWeights: [{ unit: 'el', grams: 12 }] })
const zuckerOhneLöffel = ingredient(2, 'Zucker', { densityGPerMl: 0.85 })
const knoblauch = ingredient(3, 'Knoblauch', { unitWeights: [{ unit: 'zehe', grams: 4 }] })
const zwiebel = ingredient(4, 'Zwiebel', { pieceWeightG: 80 })
const milch = ingredient(5, 'Milch', { densityGPerMl: 1.03 })
const salz = ingredient(6, 'Salz', { densityGPerMl: 1.2 })
const mehl = ingredient(7, 'Mehl')
const backpulver = ingredient(8, 'Backpulver', { unitWeights: [{ unit: 'pck', grams: 15 }] })

const grams = (amount: string | null, unit: string | null, entry: Parameters<typeof toGrams>[2]) =>
  toGrams(amountValue(amount), unit, entry)

describe('toGrams', () => {
  it('1: takes the entry’s own unit weight first, in any spelling of the unit', () => {
    expect(grams('2', 'Zehen', knoblauch)).toBe(8)
    expect(grams('2', 'EL', zucker)).toBe(24)
    expect(grams('1', 'Päckchen', backpulver)).toBe(15)
    expect(grams('2', 'Pck.', backpulver)).toBe(30)
    expect(grams('2', 'Kugeln', ingredient(9, 'Mozzarella', { unitWeights: [{ unit: 'kugel', grams: 125 }] }))).toBe(
      250,
    )
    expect(grams('3', 'Scheiben', ingredient(10, 'Toast', { unitWeights: [{ unit: 'scheibe', grams: 25 }] }))).toBe(75)
  })

  it('copes with an entry cached before the catalog had unit weights', () => {
    const old = { ...zwiebel, unitWeights: undefined } as unknown as typeof zwiebel
    expect(grams('1', null, old)).toBe(80)
  })

  it('2: converts metric units, volume only through the density', () => {
    expect(grams('250', 'g', mehl)).toBe(250)
    expect(grams('1,5', 'kg', mehl)).toBe(1500)
    expect(grams('500', 'mg', mehl)).toBe(0.5)
    expect(grams('200', 'ml', milch)).toBeCloseTo(206)
    expect(grams('1', 'l', milch)).toBeCloseTo(1030)
    expect(grams('2', 'cl', milch)).toBeCloseTo(20.6)
    expect(grams('200', 'ml', mehl)).toBeNull()
  })

  it('3: converts EL (15 ml), TL (5 ml) and Tasse (250 ml) through the density', () => {
    expect(grams('2', 'EL', zuckerOhneLöffel)).toBeCloseTo(25.5)
    expect(grams('1', 'TL', salz)).toBeCloseTo(6)
    expect(grams('1', 'Tasse', milch)).toBeCloseTo(257.5)
    expect(grams('1', 'Esslöffel', milch)).toBeCloseTo(15.45)
    expect(grams('1', 'EL', mehl)).toBeNull()
  })

  it('4: converts pieces, without a unit or with Stück, through the piece weight', () => {
    expect(grams('1', null, zwiebel)).toBe(80)
    expect(grams('2', 'Stück', zwiebel)).toBe(160)
    expect(grams('½', 'St.', zwiebel)).toBe(40)
    expect(grams('1', null, mehl)).toBeNull()
  })

  it('5: has no conversion otherwise', () => {
    expect(grams('etwas', null, salz)).toBeNull()
    expect(grams(null, 'g', mehl)).toBeNull()
    expect(grams('1', 'Prise', salz)).toBeNull()
    expect(grams('1', 'Kiste', zwiebel)).toBeNull()
  })
})

describe('gramsPerUnit for a Stange (#616)', () => {
  const base = { densityGPerMl: null, pieceWeightG: 15, unitWeights: [] }
  it('counts as one piece unless the entry has its own Stange weight', () => {
    expect(gramsPerUnit('Stangen', base)).toBe(15)
    expect(gramsPerUnit('Stange', { ...base, unitWeights: [{ unit: 'stange', grams: 20 }] })).toBe(20)
    expect(gramsPerUnit('Stange', { ...base, pieceWeightG: null })).toBeNull()
  })
})
