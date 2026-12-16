import { describe, it, expect } from 'vitest'
import { conversions } from './convert'
import { ingredient } from '../test/ingredients'

const zucker = ingredient(1, 'Zucker', { unitWeights: [{ unit: 'el', grams: 12 }] })
const sahne = ingredient(2, 'Sahne', { densityGPerMl: 1 })
const ei = ingredient(3, 'Ei', { pieceWeightG: 55 })

describe('conversions', () => {
  it('converts "2 EL Zucker" exactly to ml and through the catalog to grams', () => {
    expect(conversions('2', 'EL', zucker)).toEqual(['30 ml', '≈ 24 g'])
  })

  it('shows "500 g" as "0,5 kg"', () => {
    expect(conversions('500', 'g')).toEqual(['0,5 kg'])
  })

  it('shows "1 l" as "1000 ml" and "4 Tassen"', () => {
    const shown = conversions('1', 'l')
    expect(shown).toContain('1000 ml')
    expect(shown).toContain('4 Tassen')
  })

  it('has nothing for "2 Zehen" without a catalog entry', () => {
    expect(conversions('2', 'Zehen')).toEqual([])
  })

  it('converts the scaled amount', () => {
    expect(conversions('4', 'EL', zucker)).toEqual(['60 ml', '≈ 48 g'])
  })

  it('converts both ends of a range', () => {
    expect(conversions('2–3', 'EL', zucker)).toEqual(['30–45 ml', '≈ 24–36 g'])
  })

  it('has nothing for an amount that is not a number', () => {
    expect(conversions('etwas', 'EL', zucker)).toEqual([])
    expect(conversions(null, 'EL', zucker)).toEqual([])
  })

  it('leaves out unreadable values', () => {
    expect(conversions('2', 'g')).toEqual([])
    expect(conversions('1', 'TL')).not.toContain(expect.stringMatching(/Tasse/))
  })

  it('marks every value of an approximate amount', () => {
    expect(conversions('2', 'EL', zucker, true)).toEqual(['≈ 30 ml', '≈ 24 g'])
  })

  it('checks the readable range after rounding and merges a range whose ends round alike', () => {
    expect(conversions('19,5', 'ml')).not.toContain('≈ 4 TL')
    expect(conversions('65–75', 'ml')).toContain('≈ ¼ Tasse')
  })

  it('shows spoons and cups in quarters', () => {
    expect(conversions('2', 'TL')).toContain('≈ ¾ EL')
    expect(conversions('375', 'ml')).toContain('1½ Tassen')
    expect(conversions('100', 'ml')).toContain('≈ 6¾ EL')
    expect(conversions('125', 'ml')).toContain('½ Tasse')
  })

  it('rounds grams and millilitres to whole numbers, below 10 to one decimal', () => {
    expect(conversions('1', 'TL', zucker)).toContain('≈ 4 g')
    expect(conversions('1,5', 'TL')).toContain('7,5 ml')
    expect(conversions('0,0125', 'l')).toContain('≈ 13 ml')
  })

  it('converts weight to volume through the density', () => {
    expect(conversions('200', 'g', sahne)).toContain('≈ 200 ml')
  })

  it('derives the density from an own spoon weight', () => {
    expect(conversions('100', 'ml', zucker)).toContain('≈ 80 g')
  })

  it('converts pieces to weight only', () => {
    expect(conversions('2', null, ei)).toEqual(['≈ 110 g'])
    expect(conversions('2', 'Stück', ei)).toEqual(['≈ 110 g'])
  })

  it('shows at most four, exact ones first, then the nearest unit', () => {
    // Candidates: 500 ml, 50 cl, 2 Tassen, ≈ 500 g, ≈ 0,5 kg.
    expect(conversions('0,5', 'l', sahne)).toEqual(['2 Tassen', '50 cl', '500 ml', '≈ 0,5 kg'])
  })
})
