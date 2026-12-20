import { describe, expect, it } from 'vitest'
import { applyQuery, buildSearchQuery } from './query'
import { DEFAULT_STATE } from './state'
import type { Recipe } from '../api/protocol'

describe('buildSearchQuery', () => {
  it('maps facets and sort, omitting inactive ones', () => {
    const q = buildSearchQuery({
      ...DEFAULT_STATE,
      tags: ['vegan'],
      ingredients: [3],
      durationMax: 30,
      role: 'owner',
      collab: 'shared',
      sortKey: 'overall',
      sortDir: 'desc',
    })
    expect(q).toEqual({
      filters: {
        tags: ['vegan'],
        ingredients: [3],
        maxWorkTime: 30,
        accessRights: ['owner'],
        shareStates: ['shared'],
      },
      sort: { field: 'totalTime', order: 'desc' },
    })
  })

  it("maps sortKey 'work' to the workTime sort field", () => {
    expect(buildSearchQuery({ ...DEFAULT_STATE, sortKey: 'work' }).sort?.field).toBe('workTime')
  })

  it('omits the filters object entirely when no facet is active, and never sends categories', () => {
    const q = buildSearchQuery({ ...DEFAULT_STATE, categories: [1, 2] })
    expect(q.filters).toBeUndefined()
    expect(q.sort).toEqual({ field: 'name', order: 'asc' })
  })
})

function recipe(over: Partial<Recipe>): Recipe {
  return {
    id: 1,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'x',
    tags: [],
    source: null,
    rating: [],
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: null,
    sizeText: null,
    notes: [],
    mainImage: null,
    images: [],
    sections: [],
    ...over,
  }
}

describe('applyQuery', () => {
  const recipes = [
    recipe({ id: 1, name: 'B', tags: ['vegan'], workMinutes: 40 }),
    recipe({ id: 2, name: 'A', tags: [], workMinutes: 10 }),
  ]

  it('filters by tags', () => {
    const out = applyQuery(recipes, { filters: { tags: ['vegan'] } }, 1)
    expect(out.map((r) => r.id)).toEqual([1])
  })

  it('filters a tag variant by exactly its id (#774)', () => {
    const variants = [
      recipe({ id: 1, tags: ['Vegan'] }),
      recipe({ id: 2, tags: ['Vegan~fluent:1f331'] }),
      recipe({ id: 3, tags: ['Vegan~lucide:leaf'] }),
    ]
    const ids = (tag: string) => applyQuery(variants, { filters: { tags: [tag] } }, 1).map((r) => r.id)
    expect(ids('Vegan~fluent:1f331')).toEqual([2])
    expect(ids('Vegan')).toEqual([1])
    expect(ids('Vegan~lucide:leaf')).toEqual([3])
  })

  it('filters by maxWorkTime (unknown excluded)', () => {
    const out = applyQuery(recipes, { filters: { maxWorkTime: 20 } }, 1)
    expect(out.map((r) => r.id)).toEqual([2])
  })

  it('sorts by name ascending', () => {
    const out = applyQuery(recipes, { sort: { field: 'name', order: 'asc' } }, 1)
    expect(out.map((r) => r.id)).toEqual([2, 1])
  })
})

describe('applyQuery time sorts', () => {
  // Work and overall orders differ on purpose, so swapping the two fields fails.
  const timed = [
    recipe({ id: 1, workMinutes: 40, overallMinutes: 50 }),
    recipe({ id: 2, workMinutes: 10, overallMinutes: 90 }),
    recipe({ id: 3 }),
  ]

  it('sorts by workTime ascending, unknown last', () => {
    const out = applyQuery(timed, { sort: { field: 'workTime', order: 'asc' } }, 1)
    expect(out.map((r) => r.id)).toEqual([2, 1, 3])
  })

  it('sorts by totalTime descending, unknown still last', () => {
    const out = applyQuery(timed, { sort: { field: 'totalTime', order: 'desc' } }, 1)
    expect(out.map((r) => r.id)).toEqual([2, 1, 3])
  })
})

describe('applyQuery accessSince sort', () => {
  // Ids not in time order, so sorting by id alone fails.
  const shared = [
    recipe({ id: 4, myAccessSince: '2026-03-01T10:00:00+00:00' }),
    recipe({ id: 1, myAccessSince: '2026-05-01T10:00:00+00:00' }),
    recipe({ id: 3 }),
    recipe({ id: 5, myAccessSince: '2026-04-01T10:00:00+00:00' }),
    recipe({ id: 2, myAccessSince: '2026-04-01T10:00:00+00:00' }),
  ]

  it('sorts descending, equal values by id ascending, unknown last', () => {
    const out = applyQuery(shared, { sort: { field: 'accessSince', order: 'desc' } }, 1)
    expect(out.map((r) => r.id)).toEqual([1, 2, 5, 4, 3])
  })

  it('sorts ascending, equal values by id ascending, unknown last', () => {
    const out = applyQuery(shared, { sort: { field: 'accessSince', order: 'asc' } }, 1)
    expect(out.map((r) => r.id)).toEqual([4, 2, 5, 1, 3])
  })

  it('orders recipes without a value by id ascending', () => {
    const out = applyQuery([recipe({ id: 9 }), recipe({ id: 7 })], { sort: { field: 'accessSince', order: 'desc' } }, 1)
    expect(out.map((r) => r.id)).toEqual([7, 9])
  })
})

describe('applyQuery updatedAt sort', () => {
  const recipes = [
    recipe({ id: 1, updatedAt: '2026-01-01T09:00:00+00:00' }),
    recipe({ id: 2, updatedAt: null }),
    recipe({ id: 3, updatedAt: '2026-03-01T09:00:00.500+00:00' }),
    recipe({ id: 4, updatedAt: '2026-01-01T09:00:00+00:00' }),
    recipe({ id: 5, updatedAt: '2026-03-01T09:00:00+00:00' }),
  ]

  it('sorts newest first by time (not string), nulls last, ties by id', () => {
    const out = applyQuery(recipes, { sort: { field: 'updatedAt', order: 'desc' } }, 1)
    expect(out.map((r) => r.id)).toEqual([3, 5, 1, 4, 2])
  })
})
