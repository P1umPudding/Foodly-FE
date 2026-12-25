import { describe, expect, it } from 'vitest'
import type { Tag } from '../../api/protocol'
import { pickListTags } from './listTags'

const tag = (id: string, icon: string | null): Tag => ({ id, icon })
const byId = Object.fromEntries(
  [
    tag('A', 'lucide:a'),
    tag('B', 'lucide:b'),
    tag('C', 'fluent:c'),
    tag('D', 'tabler:d'),
    tag('x', null),
    tag('y', null),
    tag('z', null),
  ].map((t) => [t.id, t]),
)

describe('pickListTags', () => {
  it('shows nothing without tags', () => {
    expect(pickListTags([], byId)).toEqual({ icons: [], text: null, more: 0 })
  })

  it('shows every symbol for one to three symbol tags', () => {
    expect(pickListTags(['A'], byId)).toEqual({ icons: ['A'], text: null, more: 0 })
    expect(pickListTags(['A', 'B'], byId)).toEqual({ icons: ['A', 'B'], text: null, more: 0 })
    expect(pickListTags(['C', 'A', 'B'], byId)).toEqual({ icons: ['C', 'A', 'B'], text: null, more: 0 })
  })

  it('shows two symbols and counts the rest from four on', () => {
    expect(pickListTags(['A', 'B', 'C', 'D'], byId)).toEqual({ icons: ['A', 'B'], text: null, more: 2 })
  })

  it('counts text tags into „+n“ next to symbols', () => {
    expect(pickListTags(['x', 'A', 'y'], byId)).toEqual({ icons: ['A'], text: null, more: 2 })
    expect(pickListTags(['x', 'A', 'B', 'C'], byId)).toEqual({ icons: ['A', 'B', 'C'], text: null, more: 1 })
  })

  it('shows the first tag as text when none has a symbol, and an unknown tag counts as text', () => {
    expect(pickListTags(['y', 'x', 'z'], byId)).toEqual({ icons: [], text: 'y', more: 2 })
    expect(pickListTags(['unbekannt'], byId)).toEqual({ icons: [], text: 'unbekannt', more: 0 })
  })
})

describe('pickListTags with tag variants (#765)', () => {
  it('counts a variant with a symbol ref as a symbol, also without a catalog entry', () => {
    expect(pickListTags(['x', 'Vegan~fluent:1f331'], byId)).toEqual({
      icons: ['Vegan~fluent:1f331'],
      text: null,
      more: 1,
    })
    expect(pickListTags(['A~b', 'x'], {})).toEqual({ icons: [], text: 'A~b', more: 1 })
  })
})
