import { describe, expect, it, vi } from 'vitest'
import { takeTagName, tagOptions, tokenizable } from './tagOptions'
import type { Tag, TagId } from '../../api/protocol'

const list: Tag[] = [
  { id: 'Vegetarisch', svg: 'v' },
  { id: 'Vegan', svg: 'v' },
  { id: 'Scharf', svg: null },
  { id: '{kaputt}', svg: null },
  { id: '!laut', svg: null },
]
// Without „mit Symbol …“ (#772), which its own tests cover.
const ids = (options: ReturnType<typeof tagOptions>) =>
  options.filter((o) => o.kind !== 'symbol').map((o) => (o.kind === 'tag' ? o.id : `+${o.name}`))

describe('tagOptions', () => {
  it('lists the most used tags for an empty query, in server order, at most 8', () => {
    const many: Tag[] = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, svg: null }))
    expect(ids(tagOptions(many, ''))).toEqual(['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7'])
    expect(ids(tagOptions(list, ' ', { excluded: (id) => id === 'Vegan' }))).toEqual([
      'Vegetarisch',
      'Scharf',
      '{kaputt}',
      '!laut',
    ])
  })

  it('filters case-insensitively, puts the exact match on top and offers a new name last', () => {
    expect(ids(tagOptions(list, 'VEG'))).toEqual(['Vegetarisch', 'Vegan', '+Veg'])
    expect(ids(tagOptions(list, 'vegan'))).toEqual(['Vegan'])
    expect(ids(tagOptions(list, 'Vegan', { excluded: (id) => id === 'Vegan' }))).toEqual([])
    expect(ids(tagOptions(list, 'x'.repeat(41)))).toEqual([])
  })

  it('leaves out names that make no token in text fields', () => {
    expect(ids(tagOptions(list, '', { tokenOnly: true }))).toEqual(['Vegetarisch', 'Vegan', 'Scharf'])
    expect(ids(tagOptions(list, '!', { tokenOnly: true }))).toEqual([])
    expect(tokenizable('a{b')).toBe(false)
    expect(tokenizable('Low Carb')).toBe(true)
  })

  it('offers a new name in its canonical spelling (#714)', () => {
    expect(ids(tagOptions(list, 'LOW CARB'))).toEqual(['+Low carb'])
    expect(ids(tagOptions(list, '  grill  XXL '))).toEqual(['+Grill xxl'])
  })
})

describe('tagOptions with the server hits (#700)', () => {
  const found: Tag[] = [
    { id: 'VEGAN', svg: null, recipeCount: 9 },
    { id: 'Pastagericht', svg: null, recipeCount: 3 },
    { id: 'Pasta', svg: 'pasta', recipeCount: 12 },
    { id: 'pasta', svg: null, recipeCount: 1 },
  ]

  it('appends the hits the catalog lacks after the local ones, without duplicates, with their numbers', () => {
    const options = tagOptions(list, 'pas', { found })
    expect(ids(options)).toEqual(['Pastagericht', 'Pasta', '+Pas'])
    expect(options[1]).toEqual({ kind: 'tag', id: 'Pasta', tag: found[2] })
    // „VEGAN“ is the catalog's „Vegan“: the local one stays, no second entry.
    expect(ids(tagOptions(list, 'vega', { found }))).toEqual(['Vegan', '+Vega'])
  })

  it('offers no new tag when the server knows the name (AC 4)', () => {
    expect(ids(tagOptions([], 'pasta', { found }))).toEqual(['Pastagericht', 'Pasta'])
    expect(ids(tagOptions([], 'PASTA', { found, excluded: (id) => id === 'Pasta' }))).toEqual(['Pastagericht'])
  })

  it('leaves the hits out for an empty query, and hits that make no token in text fields', () => {
    expect(ids(tagOptions([], '', { found }))).toEqual([])
    expect(ids(tagOptions([], 'x', { found: [{ id: '{x}', svg: null }], tokenOnly: true }))).toEqual(['+X'])
  })
})

describe('takeTagName', () => {
  it('takes an existing tag in its own spelling, else adds a new one', () => {
    const add = vi.fn((tag: string | Tag) => (typeof tag === 'string' ? { id: tag, svg: null } : tag))
    expect(takeTagName(list, ' #vegan ', add)).toMatchObject({ id: 'Vegan', created: false })
    expect(takeTagName(list, 'Neu', add)).toMatchObject({ id: 'Neu', created: true })
    expect(add).toHaveBeenCalledWith('Neu')
  })

  it('takes a new name in its canonical spelling, a server hit in its own (#700, #714)', () => {
    const add = vi.fn((tag: string | Tag) => (typeof tag === 'string' ? { id: tag, svg: null } : tag))
    expect(takeTagName(list, 'LOW CARB', add)).toMatchObject({ id: 'Low carb', created: true })
    const bbq: Tag = { id: 'BBQ & Grill', svg: 'bbq' }
    expect(takeTagName(list, 'bbq & grill', add, [bbq])).toMatchObject({ id: 'BBQ & Grill', created: true })
    expect(add).toHaveBeenLastCalledWith(bbq)
    expect(takeTagName(list, 'vegan', add, [{ id: 'VEGAN', svg: null }])).toMatchObject({ id: 'Vegan', created: false })
  })

  it('takes nothing empty, too long or without a valid token', () => {
    const add = vi.fn()
    for (const raw of ['', '#', 'x'.repeat(41), 'a}b', '!laut', '{kaputt}'])
      expect(takeTagName(list, raw, add)).toBeNull()
    expect(add).not.toHaveBeenCalled()
  })
})

describe('tagOptions on the name (#766)', () => {
  const variants: Tag[] = [
    { id: 'Vegan', svg: 'vegan' },
    { id: 'Vegan~fluent:1f331', svg: null },
  ]
  it('finds variants by their name, never by their ref', () => {
    expect(ids(tagOptions(variants, 'veg'))).toEqual(['Vegan', 'Vegan~fluent:1f331', '+Veg'])
    expect(ids(tagOptions(variants, 'fluent'))).toEqual(['+Fluent'])
    expect(ids(tagOptions(variants, '1f331'))).toEqual(['+1f331'])
  })
})

describe('„mit Symbol …“ (#772)', () => {
  const symbol = (options: ReturnType<typeof tagOptions>) => options.find((o) => o.kind === 'symbol')
  const variants: Tag[] = [
    { id: 'BBQ', svg: null },
    { id: 'Vegan~fluent:1f331', svg: null },
  ]

  it('comes last, also for a name that exists, in the spelling of an existing variant', () => {
    const options = tagOptions(variants, 'vegan')
    expect(options[options.length - 1]).toEqual({ kind: 'symbol', name: 'Vegan' })
    expect(symbol(tagOptions(variants, 'bbq'))).toEqual({ kind: 'symbol', name: 'BBQ' })
    expect(symbol(tagOptions([], 'grill', { found: [{ id: 'grill~lucide:flame', svg: null }] }))).toEqual({
      kind: 'symbol',
      name: 'grill',
    })
  })

  it('a new name in its canonical spelling; none for an empty query, a typed ref, a too long name or no token', () => {
    expect(symbol(tagOptions([], 'LOW CARB'))).toEqual({ kind: 'symbol', name: 'Low carb' })
    expect(symbol(tagOptions(variants, ''))).toBeUndefined()
    expect(symbol(tagOptions(variants, 'Vegan~lucide:leaf'))).toBeUndefined()
    expect(symbol(tagOptions([], 'x'.repeat(41)))).toBeUndefined()
    expect(symbol(tagOptions([], '!laut', { tokenOnly: true }))).toBeUndefined()
    expect(symbol(tagOptions([], '!laut'))).toEqual({ kind: 'symbol', name: '!Laut' })
  })
})

describe('the spelling of a new name follows a same-named variant (#772)', () => {
  it('„hinzufügen“ shows what goes in, normalised', () => {
    expect(ids(tagOptions([{ id: 'BBQ~lucide:flame', svg: null }], 'bbq'))).toEqual(['BBQ~lucide:flame', '+BBQ'])
    expect(symbol([{ id: 'Low  Carb', svg: null }], 'low carb')).toEqual({ kind: 'symbol', name: 'Low Carb' })
  })
  const symbol = (tags: Tag[], q: string) => tagOptions(tags, q).find((o) => o.kind === 'symbol')
})

describe('takeTagName with a variant (#772)', () => {
  it('takes the spelling of a variant with the same name, else the canonical one', () => {
    const add = vi.fn((tag: TagId | Tag) => ({ id: typeof tag === 'string' ? tag : tag.id, svg: null }))
    const list: Tag[] = [{ id: 'BBQ', svg: null }]
    expect(takeTagName(list, 'bbq~lucide:flame', add)?.id).toBe('BBQ~lucide:flame')
    expect(takeTagName(list, 'vegan~fluent:1f331', add)?.id).toBe('Vegan~fluent:1f331')
    expect(takeTagName([], 'pasta~fluent:1f35d', add, [{ id: 'pasta', svg: null }])?.id).toBe('pasta~fluent:1f35d')
  })
})
