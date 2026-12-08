import { loadPersisted, savePersisted, loadCollapsed, saveCollapsed } from './persistence'
import { DEFAULT_STATE } from './state'

beforeEach(() => localStorage.clear())

const store = (state: Record<string, unknown>) =>
  localStorage.setItem('foodly:list-state:1', JSON.stringify({ version: 1, state }))

describe('persistence', () => {
  it('round-trips everything except search', () => {
    savePersisted(1, { ...DEFAULT_STATE, tags: ['Vegan'], search: 'secret', detail: 'compact' })
    const loaded = loadPersisted(1)
    expect(loaded?.tags).toEqual(['Vegan'])
    expect(loaded?.detail).toBe('compact')
    expect('search' in (loaded ?? {})).toBe(false)
  })
  it('returns null when nothing stored', () => {
    expect(loadPersisted(1)).toBeNull()
  })
  it('namespaces by user', () => {
    savePersisted(1, { ...DEFAULT_STATE, tags: ['A'] })
    expect(loadPersisted(2)).toBeNull()
  })
  it('discards a version mismatch', () => {
    localStorage.setItem('foodly:list-state:1', JSON.stringify({ version: 99, state: { tags: ['X'] } }))
    expect(loadPersisted(1)).toBeNull()
  })
  it('keeps a stored tiles view', () => {
    savePersisted(1, { ...DEFAULT_STATE, detail: 'tiles' })
    expect(loadPersisted(1)?.detail).toBe('tiles')
  })
  it('replaces an unknown stored view with detailed and keeps the rest', () => {
    localStorage.setItem(
      'foodly:list-state:1',
      JSON.stringify({ version: 1, state: { tags: ['X'], grouped: false, detail: 'nonsense' } }),
    )
    expect(loadPersisted(1)).toMatchObject({ tags: ['X'], grouped: false, detail: 'detailed' })
  })
  it('replaces unknown sort, direction, role and collab with defaults and keeps the rest', () => {
    store({ sortKey: 'date', sortDir: 'up', role: 'boss', collab: 7, tags: ['X'], detail: 'tiles' })
    expect(loadPersisted(1)).toMatchObject({
      sortKey: 'name',
      sortDir: 'asc',
      role: 'any',
      collab: 'any',
      tags: ['X'],
      detail: 'tiles',
    })
  })
  it.each([['x'], ['12'], [5], [null], [{}]])('drops non-array categories %j instead of crashing', (categories) => {
    store({ categories, tags: ['X'] })
    expect(loadPersisted(1)).toMatchObject({ categories: [], tags: ['X'] })
  })
  it('drops non-array tags and ingredients and keeps only valid entries', () => {
    store({ tags: 'abc', ingredients: {} })
    expect(loadPersisted(1)).toMatchObject({ tags: [], ingredients: [] })
    store({ tags: ['A', 3, { a: 1 }], categories: [1, 'x', 2.5, 3], ingredients: [4] })
    expect(loadPersisted(1)).toMatchObject({ tags: ['A'], categories: [1, 3], ingredients: [4] })
  })
  it('replaces a non-boolean grouped and a non-number duration with defaults', () => {
    store({ grouped: 'no', durationMax: '5' })
    expect(loadPersisted(1)).toMatchObject({ grouped: true, durationMax: null })
    store({ grouped: false, durationMax: 30 })
    expect(loadPersisted(1)).toMatchObject({ grouped: false, durationMax: 30 })
  })
  it.each([['x'], [[]], [null]])('discards a stored state %j that is not an object', (state) => {
    localStorage.setItem('foodly:list-state:1', JSON.stringify({ version: 1, state }))
    expect(loadPersisted(1)).toBeNull()
  })
  it('discards unparseable data', () => {
    localStorage.setItem('foodly:list-state:1', '{not json')
    expect(loadPersisted(1)).toBeNull()
  })
})

describe('collapsed-category persistence', () => {
  it('round-trips the collapsed group keys', () => {
    saveCollapsed(1, new Set(['cat-3', 'uncat']))
    expect(loadCollapsed(1)?.sort()).toEqual(['cat-3', 'uncat'])
  })
  it('distinguishes "nothing stored" (null) from "stored empty" ([])', () => {
    expect(loadCollapsed(1)).toBeNull()
    saveCollapsed(1, [])
    expect(loadCollapsed(1)).toEqual([])
  })
  it('namespaces by user', () => {
    saveCollapsed(1, ['cat-1'])
    expect(loadCollapsed(2)).toBeNull()
  })
})
