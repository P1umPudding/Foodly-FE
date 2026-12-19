import { describe, expect, it } from 'vitest'
import { similarTag } from './similarTag'

describe('similarTag (#568)', () => {
  it('finds a typo of at most two letters in a name of five or more', () => {
    expect(similarTag('Vegetarich', ['Vegan', 'Vegetarisch'])).toBe('Vegetarisch')
    expect(similarTag('Suppr', ['Suppe'])).toBe('Suppe')
    expect(similarTag('Supxyz', ['Suppe'])).toBeNull()
  })

  it('ignores typos in short names, but not prefixes of three or more', () => {
    expect(similarTag('Sup', ['Suppe'])).toBe('Suppe')
    expect(similarTag('Tofu', ['Tafu'])).toBeNull()
    expect(similarTag('Su', ['Suppe'])).toBeNull()
    expect(similarTag('Suppenküche', ['Suppe'])).toBe('Suppe')
  })

  it('is case-insensitive and never offers the same tag', () => {
    expect(similarTag('VEGETARISH', ['vegetarisch'])).toBe('vegetarisch')
    expect(similarTag('Vegan', ['vegan'])).toBeNull()
  })

  it('prefers the closest, then the first in suggestion order', () => {
    expect(similarTag('Scharfe', ['Scharf', 'Scharfes Essen'])).toBe('Scharf')
    expect(similarTag('Pastaa', ['Pasta', 'Pastas'])).toBe('Pasta')
  })
})

describe('similarTag by name (#766)', () => {
  it('compares names, never a symbol ref; another variant of the same name is no typo', () => {
    expect(similarTag('Vegann', ['Vegan~fluent:1f331'])).toBe('Vegan~fluent:1f331')
    expect(similarTag('Vegan', ['Vegan~fluent:1f331'])).toBeNull()
    expect(similarTag('fluent', ['Vegan~fluent:1f331'])).toBeNull()
  })
})
