import { describe, expect, it } from 'vitest'
import { unitKey } from './unitKey'

describe('unitKey', () => {
  it.each(['Bund', 'Bündel', 'Bündeln', 'bd'])('reads %s as a Bund (#616)', (unit) => {
    expect(unitKey(unit)).toBe('bd')
  })

  it('keeps the other forms', () => {
    expect(unitKey('Päckchen')).toBe('pck')
    expect(unitKey('Stangen')).toBe('stange')
    expect(unitKey(null)).toBe('')
  })
})
