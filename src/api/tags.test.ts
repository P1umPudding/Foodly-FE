import { describe, expect, it } from 'vitest'
import { findTag, normalizeTagName, tagLength } from './tags'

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
