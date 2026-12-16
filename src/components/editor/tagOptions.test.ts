import { describe, expect, it, vi } from 'vitest'
import { takeTagName, tagOptions, tokenizable } from './tagOptions'
import type { Tag } from '../../api/protocol'

const list: Tag[] = [
  { id: 'Vegetarisch', svg: 'v' },
  { id: 'Vegan', svg: 'v' },
  { id: 'Scharf', svg: null },
  { id: '{kaputt}', svg: null },
  { id: '!laut', svg: null },
]
const ids = (options: ReturnType<typeof tagOptions>) => options.map((o) => (o.kind === 'tag' ? o.id : `+${o.name}`))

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
    expect(ids(tagOptions(list, 'VEG'))).toEqual(['Vegetarisch', 'Vegan', '+VEG'])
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
})

describe('takeTagName', () => {
  it('takes an existing tag in its own spelling, else adds a new one', () => {
    const add = vi.fn((id: string) => ({ id, svg: null }))
    expect(takeTagName(list, ' #vegan ', add)).toEqual({ id: 'Vegan', created: false })
    expect(takeTagName(list, 'Neu', add)).toEqual({ id: 'Neu', created: true })
    expect(add).toHaveBeenCalledWith('Neu')
  })

  it('takes nothing empty, too long or without a valid token', () => {
    const add = vi.fn()
    for (const raw of ['', '#', 'x'.repeat(41), 'a}b', '!laut', '{kaputt}'])
      expect(takeTagName(list, raw, add)).toBeNull()
    expect(add).not.toHaveBeenCalled()
  })
})
