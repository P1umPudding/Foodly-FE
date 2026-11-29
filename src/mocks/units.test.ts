import { describe, expect, it } from 'vitest'
import { mockRequest, mockData, CURRENT_USER_ID } from './index'
import { unitsOf } from '../glossary/units'

describe('mock units of my recipes', () => {
  it('lists the units of own recipes only, once each', async () => {
    const units = (await mockRequest('units.mine')) as string[]
    const own = new Set(mockData.recipes.filter((r) => r.owner === CURRENT_USER_ID).flatMap(unitsOf))
    const foreignOnly = mockData.recipes
      .filter((r) => r.owner !== CURRENT_USER_ID)
      .flatMap(unitsOf)
      .filter((u) => !own.has(u))
    expect(new Set(units)).toEqual(own)
    expect(units).toHaveLength(own.size)
    // The mock data has a unit only foreign recipes use (Päckchen), so the filter is actually exercised.
    expect(foreignOnly.length).toBeGreaterThan(0)
    for (const u of foreignOnly) expect(units).not.toContain(u)
  })
})
