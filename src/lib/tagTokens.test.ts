import { describe, expect, it } from 'vitest'
import { plainTagText } from './tagTokens'

describe('plainTagText', () => {
  it('reads a token as the name of its tag', () => {
    const byId = { Vegan: { id: 'Vegan', icon: 'fluent:1f331' } }
    expect(plainTagText('{Vegan}, {!Vegan}, {Vegan~fluent:1f331}', byId)).toBe('Vegan, Vegan, Vegan')
  })

  it('reads one the catalog does not have as its name, without braces and `!` (#610)', () => {
    expect(plainTagText('{Backzeit} 30 min, {!Foo}', {})).toBe('Backzeit 30 min, Foo')
  })
})
