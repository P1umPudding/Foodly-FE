import { describe, expect, it } from 'vitest'
import { damerauLevenshtein, groupIngredientTexts, similar, trigramSimilarity } from './ingredientGrouping'
import type { AdminIngredientText } from '../api/protocol'

const catalog = [
  { id: 1, name: 'Zwiebel', plural: 'Zwiebeln', aliases: ['Gemüsezwiebel'] },
  { id: 2, name: 'Knoblauch', plural: null, aliases: [] },
  { id: 3, name: 'Reis', plural: null, aliases: [] },
  { id: 4, name: 'Tomaten (gehackt)', plural: null, aliases: [] },
  { id: 5, name: 'Petersilie', plural: null, aliases: [] },
]

let n = 0
const text = (
  t: string,
  lines = 1,
  recipes = lines,
  units: AdminIngredientText['units'] = [],
): AdminIngredientText => ({
  key: `${t.toLowerCase()}#${n++}`,
  text: t,
  lines,
  recipes,
  units,
})
const group = (...texts: AdminIngredientText[]) => groupIngredientTexts(texts, catalog)
const only = (t: AdminIngredientText) => {
  const [g] = group(t)
  return { ...g.lead, suggestion: g.suggestion }
}

describe('groupIngredientTexts: one text', () => {
  it('finds an entry by its plural, certain', () => {
    expect(only(text('Zwiebeln'))).toMatchObject({
      core: 'Zwiebeln',
      suffix: null,
      hasAmount: false,
      suggestion: { kind: 'existing', name: 'Zwiebel', certain: true },
    })
  })

  it('finds an entry by its alias, certain', () => {
    expect(only(text('gemüsezwiebel')).suggestion).toEqual({ kind: 'existing', name: 'Zwiebel', certain: true })
  })

  it('cuts the Zusatz after a comma', () => {
    expect(only(text('Zwiebeln, gehackt'))).toMatchObject({
      core: 'Zwiebeln',
      suffix: 'gehackt',
      suggestion: { kind: 'existing', name: 'Zwiebel', certain: true },
    })
  })

  it('cuts a bracket, but keeps a catalog name that has one', () => {
    expect(only(text('Knoblauch (frisch)'))).toMatchObject({
      core: 'Knoblauch',
      suffix: 'frisch',
      suggestion: { kind: 'existing', name: 'Knoblauch', certain: true },
    })
    expect(only(text('Tomaten (gehackt)'))).toMatchObject({ suffix: null, suggestion: { certain: true } })
  })

  it('cuts preparation words with their endings', () => {
    expect(only(text('frische Petersilie, gehackt'))).toMatchObject({
      core: 'Petersilie',
      suffix: 'gehackt, frische',
      suggestion: { kind: 'existing', name: 'Petersilie', certain: true },
    })
    expect(only(text('Zwiebel in Ringen'))).toMatchObject({ core: 'Zwiebel', suffix: 'in Ringen' })
  })

  it('takes a catalog prefix only to separate the Zusatz: not certain', () => {
    expect(only(text('Zwiebel rot'))).toMatchObject({
      core: 'Zwiebel',
      suffix: 'rot',
      suggestion: { kind: 'existing', name: 'Zwiebel', certain: false },
    })
  })

  it('suggests a near spelling, not certain', () => {
    expect(only(text('Zwibel')).suggestion).toEqual({ kind: 'existing', name: 'Zwiebel', certain: false })
    expect(only(text('Knoblach')).suggestion).toEqual({ kind: 'existing', name: 'Knoblauch', certain: false })
  })

  it('allows only one edit below 5 characters', () => {
    expect(only(text('Mais')).suggestion).toEqual({ kind: 'new', name: 'Mais', plural: null })
    expect(only(text('Ries')).suggestion).toEqual({ kind: 'existing', name: 'Reis', certain: false })
  })

  it('suggests a new entry for an unknown text', () => {
    expect(only(text('tahini')).suggestion).toEqual({ kind: 'new', name: 'Tahini', plural: null })
  })

  it('marks a leftover amount and leaves it out of the core', () => {
    expect(only(text('2 Zwiebeln'))).toMatchObject({
      core: 'Zwiebeln',
      hasAmount: true,
      suggestion: { kind: 'existing', name: 'Zwiebel', certain: true },
    })
    expect(only(text('- Zwiebeln')).hasAmount).toBe(false)
  })

  it('counts a unit without a number as a leftover amount too', () => {
    expect(only(text('EL Zucker'))).toMatchObject({ core: 'Zucker', hasAmount: true })
    expect(only(text('Prise Salz'))).toMatchObject({ core: 'Salz', hasAmount: true })
    expect(only(text('Bund Petersilie, gehackt'))).toMatchObject({
      core: 'Petersilie',
      suffix: 'gehackt',
      hasAmount: true,
      suggestion: { kind: 'existing', name: 'Petersilie', certain: true },
    })
    // Only a whole known unit: „Gouda“ is not „g“, „Dosenmilch“ not „Dose“.
    expect(only(text('Gouda')).hasAmount).toBe(false)
    expect(only(text('Dosenmilch')).hasAmount).toBe(false)
  })
})

describe('groupIngredientTexts: groups', () => {
  it('puts spellings of one entry together: lead with the most lines, sums, top unit', () => {
    const groups = group(
      text('Zwiebeln', 5, 4, [{ unit: null, lines: 5 }]),
      text('Zwibel', 1, 1, [{ unit: 'g', lines: 1 }]),
      text('2 Zwiebeln, gewürfelt', 3, 3, [
        { unit: 'g', lines: 2 },
        { unit: null, lines: 1 },
      ]),
      text('Tahini', 2),
    )
    expect(groups).toHaveLength(2)
    const [zwiebel, tahini] = groups
    expect(zwiebel.lead.text).toBe('Zwiebeln')
    expect(zwiebel.members.map((m) => m.text)).toEqual(['Zwiebeln', '2 Zwiebeln, gewürfelt', 'Zwibel'])
    expect(zwiebel).toMatchObject({ lines: 9, recipesUpTo: 8, topUnit: null })
    expect(zwiebel.suggestion).toEqual({ kind: 'existing', name: 'Zwiebel', certain: true })
    expect(tahini.suggestion).toEqual({ kind: 'new', name: 'Tahini', plural: null })
  })

  it('merges similar unknown spellings and finds the plural among them', () => {
    const [g, ...rest] = group(text('Kichererbsen', 3), text('kichererbse', 2), text('Kicherebsen', 1))
    expect(rest).toHaveLength(0)
    expect(g.suggestion).toEqual({ kind: 'new', name: 'Kichererbse', plural: 'Kichererbsen' })
  })

  it('does not chain unrelated words through similar neighbours', () => {
    const groups = group(text('Lachs', 4), text('Lauch', 3), text('Rauch', 2), text('Bauch', 1))
    // Each joins the first similar anchor, the most used first: Lachs takes Lauch; Rauch (not near Lachs) and Bauch
    // start or join their own.
    expect(groups.map((g) => g.members.map((m) => m.text))).toEqual([
      ['Lachs', 'Lauch'],
      ['Rauch', 'Bauch'],
    ])
  })

  it('keeps texts without a core apart and drops a stray bracket', () => {
    expect(group(text('500 g'), text('(optional)'))).toHaveLength(2)
    expect(only(text('Zwiebel rot)'))).toMatchObject({ core: 'Zwiebel', suffix: 'rot' })
  })

  it('orders groups by recipes, then lines; ties alphabetically by lead', () => {
    const groups = group(text('Tahini', 2, 1), text('Zwiebeln', 1, 3), text('Agavendicksaft', 2, 1))
    expect(groups.map((g) => g.lead.text)).toEqual(['Zwiebeln', 'Agavendicksaft', 'Tahini'])
  })

  it('gives the same groups for any input order', () => {
    const texts = [
      text('Zwiebeln', 2),
      text('Zwibel', 2),
      text('zwiebel rot', 2),
      text('Tahini', 1),
      text('Tahin', 1),
      text('Mais', 3),
      text('Ries', 1),
    ]
    const expected = groupIngredientTexts(texts, catalog)
    for (const order of [[...texts].reverse(), [3, 0, 6, 2, 5, 1, 4].map((i) => texts[i])])
      expect(groupIngredientTexts(order, catalog)).toEqual(expected)
  })
})

describe('similarity', () => {
  it('counts a swap of neighbours as one edit', () => {
    expect(damerauLevenshtein('zwiebel', 'zwiebel')).toBe(0)
    expect(damerauLevenshtein('zwiebel', 'zwibeel')).toBe(1)
    expect(damerauLevenshtein('reis', 'mais')).toBe(2)
  })

  it('measures trigrams like pg_trgm', () => {
    expect(trigramSimilarity('reis', 'reis')).toBe(1)
    expect(trigramSimilarity('', 'reis')).toBe(0)
    expect(trigramSimilarity('reis', 'mais')).toBeLessThan(0.5)
  })

  it('uses the stricter threshold for short words', () => {
    expect(similar('reis', 'mais')).toBe(false)
    expect(similar('kicherebsen', 'kichererbsen')).toBe(true)
  })
})

describe('placement (#709)', () => {
  const texts = () => [text('Zwiebeln', 5), text('Zwibeln', 2), text('Tahin', 3, 2), text('Tahina', 1)]

  it('without a placement, every group sits in the bucket of its lead', () => {
    const groups = groupIngredientTexts(texts(), catalog)
    expect(groups.map((g) => g.bucket)).toEqual(groups.map((g) => `g:${g.key}`))
  })

  it('splits a spelling into its own group with its own suggestion and moves one into another group', () => {
    const t = texts()
    const [zwiebeln, zwibeln, tahin] = t
    const auto = groupIngredientTexts(t, catalog)
    const tahinGroup = auto.find((g) => g.lead.key === tahin.key)!
    expect(auto.find((g) => g.lead.key === zwiebeln.key)!.members).toHaveLength(2)

    const split = groupIngredientTexts(t, catalog, new Map([[zwibeln.key, 's:1']]))
    const own = split.find((g) => g.bucket === 's:1')!
    expect(own.members.map((m) => m.key)).toEqual([zwibeln.key])
    expect(own.suggestion).toEqual({ kind: 'existing', name: 'Zwiebel', certain: false })
    expect(split.find((g) => g.lead.key === zwiebeln.key)).toMatchObject({ lines: 5, recipesUpTo: 5 })

    const moved = groupIngredientTexts(t, catalog, new Map([[zwibeln.key, tahinGroup.bucket]]))
    expect(moved.find((g) => g.lead.key === zwiebeln.key)).toMatchObject({ lines: 5, recipesUpTo: 5 })
    expect(moved.find((g) => g.bucket === tahinGroup.bucket)).toMatchObject({ lines: 6, recipesUpTo: 5 })
  })

  it('keeps the bucket when the lead leaves, and drops a group nobody is left in', () => {
    const t = texts()
    const [zwiebeln, , tahin, tahina] = t
    const auto = groupIngredientTexts(t, catalog)
    const zwiebelBucket = auto.find((g) => g.lead.key === zwiebeln.key)!.bucket
    const tahinBucket = auto.find((g) => g.lead.key === tahin.key)!.bucket
    const regrouped = groupIngredientTexts(
      t,
      catalog,
      new Map([
        [zwiebeln.key, 's:1'],
        [tahin.key, zwiebelBucket],
        [tahina.key, zwiebelBucket],
      ]),
    )
    expect(regrouped.find((g) => g.bucket === tahinBucket)).toBeUndefined()
    expect(regrouped.find((g) => g.bucket === zwiebelBucket)!.members).toHaveLength(3)
  })
})
