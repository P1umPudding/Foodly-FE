import { describe, expect, it } from 'vitest'
import { canonicalTagName, findTag, normalizeTagName, tagLength } from './tags'

describe('free tag names (#568)', () => {
  it('normalises like the backend', () => {
    expect(normalizeTagName('  Meal   Prep ')).toBe('Meal Prep')
    expect(normalizeTagName(' #Vegan ')).toBe('Vegan')
    expect(normalizeTagName('#  Low\tCarb')).toBe('Low Carb')
    expect(normalizeTagName('##x')).toBe('#x')
    expect(normalizeTagName(' # ')).toBe('')
  })

  it('finds a tag case-insensitively, also one stored before normalising', () => {
    const tags = [{ id: 'Vegan' }, { id: 'Low  Carb' }]
    expect(findTag(tags, ' #VEGAN')?.id).toBe('Vegan')
    expect(findTag(tags, 'low carb')?.id).toBe('Low  Carb')
    expect(findTag(tags, 'Vega')).toBeUndefined()
  })

  it('counts characters, not UTF-16 units', () => {
    expect(tagLength('🌶️x')).toBe(3)
  })
})

// The same cases as the backend's canonical_tag_name test (#714, Stortox/foodly-backend src/services/validation.rs).
describe('canonical tag spelling (#714)', () => {
  it.each([
    ['vegan', 'Vegan'],
    ['VEGAN', 'Vegan'],
    [' Vegan ', 'Vegan'],
    ['low carb', 'Low carb'],
    ['Low Carb', 'Low carb'],
    ['LOW CARB', 'Low carb'],
    ['bbq', 'Bbq'],
    ['BBQ', 'Bbq'],
    ['BBQ sauce', 'Bbq sauce'],
    ['grill XXL', 'Grill xxl'],
    ['REIS', 'Reis'],
    ['schnell & einfach', 'Schnell & einfach'],
    ['ÄPFEL', 'Äpfel'],
    ['äpfel', 'Äpfel'],
    ['SÜSS', 'Süss'],
    ['süß', 'Süß'],
    ['LOW-CARB', 'Low-carb'],
    ['5MIN', '5min'],
    ['5 minuten', '5 Minuten'],
    ['(vegan)', '(Vegan)'],
    ['x BBQ', 'X bbq'],
    ['ßa', 'ßa'],
    ['ßa b', 'ßa b'],
    ['#meal  PREP', 'Meal prep'],
    ['A', 'A'],
  ])('%j → %j, and stays so', (raw, canonical) => {
    expect(canonicalTagName(raw)).toBe(canonical)
    expect(canonicalTagName(canonical)).toBe(canonical)
  })

  it('leaves nothing of a blank name', () => {
    expect(canonicalTagName('   ')).toBe('')
    expect(canonicalTagName('#')).toBe('')
  })
})
