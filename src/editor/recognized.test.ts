import { describe, expect, it } from 'vitest'
import { draftFromImported, readImported } from './imported'
import { draftFromFields } from './recognized'

const catalog = [
  { id: 7, name: 'Rote Linsen' },
  { id: 8, name: 'Zwiebel' },
]

describe('draftFromFields', () => {
  it('turns the reviewed fields into one section', () => {
    const draft = draftFromFields(
      {
        name: ' Linsensuppe ',
        ingredients: '200 g rote Linsen\n\n1 Zwiebel, gewürfelt\nSalz',
        steps: 'Kochen\n\n Würzen ',
      },
      catalog,
    )
    expect(draft.name).toBe('Linsensuppe')
    expect(draft.sections).toHaveLength(1)
    const [section] = draft.sections
    expect(
      section.ingredients.map(({ ingredient, text, amount, unit }) => ({ ingredient, text, amount, unit })),
    ).toEqual([
      { ingredient: 7, text: '', amount: '200', unit: 'g' },
      { ingredient: 8, text: 'gewürfelt', amount: '1', unit: '' },
      { ingredient: null, text: 'Salz', amount: '', unit: '' },
    ])
    expect(section.steps.map((s) => s.text)).toEqual(['Kochen', 'Würzen'])
    expect(new Set(section.ingredients.map((i) => i.key)).size).toBe(3)
  })

  it('an empty result keeps the blank rows of a new recipe', () => {
    const draft = draftFromFields({ name: '', ingredients: '', steps: '' }, catalog)
    expect(draft.sections[0].ingredients).toHaveLength(1)
    expect(draft.sections[0].steps).toHaveLength(1)
  })
})

describe('readImported / draftFromImported', () => {
  it('re-keys a handed-over import', () => {
    const draft = draftFromFields({ name: 'A', ingredients: 'Salz', steps: 'x' }, catalog)
    const state = JSON.parse(JSON.stringify({ imported: { draft, info: { kind: 'photo' } } }))
    const imported = readImported(state)
    expect(imported?.info.kind).toBe('photo')
    const read = draftFromImported(imported!)
    expect(read.name).toBe('A')
    expect(read.sections[0].key).not.toBe(draft.sections[0].key)
    expect(read.sections[0].ingredients[0].text).toBe('Salz')
  })

  it('fills what a partial draft leaves out from an empty one', () => {
    const read = draftFromImported({
      draft: { name: 'Nur Titel', source: 'https://example.org' },
      info: { kind: 'url' },
    })
    expect(read).toMatchObject({ name: 'Nur Titel', source: 'https://example.org', notes: [], sizeMode: 'portions' })
    expect(read.sections).toHaveLength(1)
  })

  it('ignores anything else', () => {
    expect(readImported(null)).toBeNull()
    expect(readImported({ fromDetail: true })).toBeNull()
    expect(readImported({ imported: { draft: { name: 1 }, info: {} } })).toBeNull()
    expect(readImported({ imported: { draft: { sections: [{}] }, info: {} } })).toBeNull()
    expect(readImported({ imported: { draft: {} } })).toBeNull()
  })
})
