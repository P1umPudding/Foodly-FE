import { afterEach, describe, expect, it } from 'vitest'
import {
  DRAFT_STORAGE_KEY,
  addEntry,
  aliasPreview,
  emptyDraft,
  ignore,
  isDone,
  linkMembers,
  loadDraft,
  prune,
  removeItem,
  saveDraft,
  summary,
  toJson,
  validateName,
} from './catalogDraft'
import example from './fixtures/catalogDraft.example.json'

const catalog = [
  { name: 'Zwiebel', plural: 'Zwiebeln', aliases: ['Gemüsezwiebel'] },
  { name: 'Frühlingszwiebel', plural: 'Frühlingszwiebeln', aliases: ['Lauchzwiebeln'] },
  { name: 'Salz', plural: null, aliases: [] },
]

const member = (
  key: string,
  core: string,
  extra: { lines?: number; suffix?: string | null; hasAmount?: boolean } = {},
) => ({
  key,
  text: core,
  core,
  lines: extra.lines ?? 1,
  suffix: extra.suffix ?? null,
  hasAmount: extra.hasAmount ?? false,
})

const draft = () => emptyDraft('2026-12-16T22:00:00Z')

afterEach(() => localStorage.clear())

describe('linkMembers: synonym rule', () => {
  it('core is an alias of the target: shows that alias, stores none', () => {
    const d = linkMembers(draft(), [member('gemüsezwiebel', 'gemüsezwiebel')], 'Zwiebel', { saveAlias: true, catalog })
    expect(d.newAliases).toEqual([])
    expect(d.links).toEqual([
      { key: 'gemüsezwiebel', ingredient: 'Zwiebel', displayName: 'Gemüsezwiebel', suffix: null },
    ])
  })

  it('core is the name or plural: no alias, no displayName', () => {
    const d = linkMembers(draft(), [member('zwiebeln, rot', 'Zwiebeln', { suffix: 'rot' })], 'zwiebel', {
      saveAlias: true,
      catalog,
    })
    expect(d.newAliases).toEqual([])
    expect(d.links).toEqual([{ key: 'zwiebeln, rot', ingredient: 'Zwiebel', displayName: null, suffix: 'rot' }])
  })

  it('unknown core with saveAlias: stored in the singular and shown', () => {
    const d = linkMembers(draft(), [member('haushaltszwiebeln', 'Haushaltszwiebeln')], 'Zwiebel', {
      saveAlias: true,
      catalog,
    })
    expect(d.newAliases).toEqual([{ ingredient: 'Zwiebel', alias: 'Haushaltszwiebel' }])
    expect(d.links[0].displayName).toBe('Haushaltszwiebel')
  })

  it('unknown core without saveAlias: only the link, displayName null', () => {
    const d = linkMembers(draft(), [member('zwibel', 'Zwibel')], 'Zwiebel', { saveAlias: false, catalog })
    expect(d.newAliases).toEqual([])
    expect(d.links).toEqual([{ key: 'zwibel', ingredient: 'Zwiebel', displayName: null, suffix: null }])
  })

  it('links no member with a leftover amount; all links carry the lead spelling’s Zusatz', () => {
    const d = linkMembers(
      draft(),
      [
        member('zwiebeln, gehackt', 'Zwiebeln', { lines: 5, suffix: 'gehackt' }),
        member('zwiebel', 'Zwiebel', { lines: 2 }),
        member('2 zwiebeln', 'Zwiebeln', { lines: 9, hasAmount: true }),
      ],
      'Zwiebel',
      { saveAlias: false, catalog },
    )
    expect(d.links.map((l) => [l.key, l.suffix])).toEqual([
      ['zwiebeln, gehackt', null],
      ['zwiebel', null],
    ])
  })

  it('takes the lead by lines for the Zusatz, and relinking replaces the old link', () => {
    let d = linkMembers(
      draft(),
      [member('a', 'Zwiebeln', { lines: 1 }), member('b', 'Zwiebeln', { lines: 3, suffix: 'rot' })],
      'Zwiebel',
      { saveAlias: false, catalog },
    )
    expect(d.links.map((l) => l.suffix)).toEqual(['rot', 'rot'])
    d = ignore(d, ['x'])
    d = linkMembers(d, [member('a', 'Salz'), member('x', 'Salz')], 'Salz', { saveAlias: false, catalog })
    expect(d.links.map((l) => [l.key, l.ingredient])).toEqual([
      ['b', 'Zwiebel'],
      ['a', 'Salz'],
      ['x', 'Salz'],
    ])
    expect(d.ignored).toEqual([])
  })

  it('stores an alias for a new entry on that entry', () => {
    let d = addEntry(draft(), { name: 'Tahin', plural: null, category: 'saucen_wuerzmittel', aliases: [] })
    d = linkMembers(d, [member('tahina', 'Tahina')], 'Tahin', { saveAlias: true, catalog })
    expect(d.newEntries[0].aliases).toEqual(['Tahina'])
    expect(d.newAliases).toEqual([])
    expect(d.links[0]).toMatchObject({ ingredient: 'Tahin', displayName: 'Tahina' })
  })

  it('stores no alias another entry already has; the link shows none', () => {
    for (const core of ['Gemüsezwiebel', 'Salz']) {
      const d = linkMembers(draft(), [member('x', core)], 'Frühlingszwiebel', { saveAlias: true, catalog })
      expect(d.newAliases).toEqual([])
      expect(d.links).toEqual([{ key: 'x', ingredient: 'Frühlingszwiebel', displayName: null, suffix: null }])
    }
  })

  it('reuses an alias already in the draft without storing it twice', () => {
    let d = linkMembers(draft(), [member('a', 'Haushaltszwiebeln')], 'Zwiebel', { saveAlias: true, catalog })
    d = linkMembers(d, [member('b', 'Haushaltszwiebel')], 'Zwiebel', { saveAlias: true, catalog })
    expect(d.newAliases).toEqual([{ ingredient: 'Zwiebel', alias: 'Haushaltszwiebel' }])
    expect(d.links.map((l) => [l.key, l.displayName])).toEqual([
      ['a', 'Haushaltszwiebel'],
      ['b', 'Haushaltszwiebel'],
    ])
  })

  it('changes nothing for a target neither the catalog nor the draft has', () => {
    const d = draft()
    expect(linkMembers(d, [member('x', 'Zwiebeln')], 'Zwiebeln', { saveAlias: true, catalog })).toBe(d)
  })
})

describe('aliasPreview', () => {
  it('says what linking would do about the synonym, as linkMembers does it', () => {
    const d = draft()
    expect(aliasPreview(d, [member('a', 'Gemüsezwiebel')], 'Zwiebel', catalog)).toEqual({
      state: 'known',
      alias: 'Gemüsezwiebel',
      displayName: 'Gemüsezwiebel',
    })
    expect(aliasPreview(d, [member('a', 'Haushaltszwiebeln')], 'Zwiebel', catalog)).toEqual({
      state: 'new',
      alias: 'Haushaltszwiebel',
    })
    expect(aliasPreview(d, [member('a', 'Gemüsezwiebel')], 'Frühlingszwiebel', catalog)).toEqual({
      state: 'conflict',
      alias: 'Gemüsezwiebel',
      conflictWith: 'Zwiebel',
    })
    const stored = linkMembers(d, [member('a', 'Haushaltszwiebeln')], 'Zwiebel', { saveAlias: true, catalog })
    expect(aliasPreview(stored, [member('b', 'Haushaltszwiebel')], 'Zwiebel', catalog)).toEqual({
      state: 'inDraft',
      alias: 'Haushaltszwiebel',
    })
    expect(aliasPreview(d, [member('a', 'x')], 'Unbekannt', catalog)).toBeNull()
    expect(aliasPreview(d, [], 'Zwiebel', catalog)).toBeNull()
  })
})

describe('edits', () => {
  it('marks linked and ignored keys as done', () => {
    let d = linkMembers(draft(), [member('a', 'Salz')], 'Salz', { saveAlias: false, catalog })
    d = ignore(d, ['b', 'b'])
    expect(d.ignored).toEqual(['b'])
    expect([isDone(d, 'a'), isDone(d, 'b'), isDone(d, 'c')]).toEqual([true, true, false])
  })

  it('removes an entry with its aliases and links, an alias from the links that showed it', () => {
    let d = addEntry(draft(), { name: 'Tahin', plural: null, category: 'saucen_wuerzmittel', aliases: [] })
    d = linkMembers(d, [member('t', 'Tahin')], 'Tahin', { saveAlias: false, catalog })
    d = linkMembers(d, [member('h', 'Haushaltszwiebeln')], 'Zwiebel', { saveAlias: true, catalog })
    expect(removeItem(d, { kind: 'entry', name: 'tahin' })).toMatchObject({ newEntries: [], links: [{ key: 'h' }] })
    const noAlias = removeItem(d, { kind: 'alias', ingredient: 'Zwiebel', alias: 'Haushaltszwiebel' })
    expect(noAlias.newAliases).toEqual([])
    expect(noAlias.links.find((l) => l.key === 'h')?.displayName).toBeNull()
    expect(removeItem(d, { kind: 'link', key: 't' }).links.map((l) => l.key)).toEqual(['h'])
  })

  it('removes an alias of a new entry from the entry and the links that showed it', () => {
    let d = addEntry(draft(), { name: 'Tahin', plural: null, category: 'saucen_wuerzmittel', aliases: [] })
    d = linkMembers(d, [member('tahina', 'Tahina')], 'Tahin', { saveAlias: true, catalog })
    d = removeItem(d, { kind: 'alias', ingredient: 'Tahin', alias: 'tahina' })
    expect(d.newEntries[0].aliases).toEqual([])
    expect(d.links[0].displayName).toBeNull()
  })

  it('replaces an entry of the same name', () => {
    let d = addEntry(draft(), { name: 'Tahin', plural: null, category: 'sonstiges', aliases: [] })
    d = addEntry(d, { name: ' tahin ', plural: ' ', category: 'saucen_wuerzmittel', aliases: [' Tahini ', ''] })
    expect(d.newEntries).toEqual([{ name: 'tahin', plural: null, category: 'saucen_wuerzmittel', aliases: ['Tahini'] }])
  })
})

describe('validateName', () => {
  const d = linkMembers(
    addEntry(draft(), { name: 'Tahin', plural: null, category: 'saucen_wuerzmittel', aliases: ['Sesampaste'] }),
    [member('h', 'Haushaltszwiebeln')],
    'Zwiebel',
    { saveAlias: true, catalog },
  )

  it('finds a catalog name, plural and alias, case-insensitive', () => {
    expect(validateName('salz', catalog, d)).toEqual({ conflictWith: 'Salz', as: 'name' })
    expect(validateName('ZWIEBELN', catalog, d)).toEqual({ conflictWith: 'Zwiebel', as: 'plural' })
    expect(validateName('Lauchzwiebeln', catalog, d)).toEqual({ conflictWith: 'Frühlingszwiebel', as: 'alias' })
  })

  it('finds the draft’s entries and aliases', () => {
    expect(validateName('tahin', catalog, d)).toEqual({ conflictWith: 'Tahin', as: 'name' })
    expect(validateName('Sesampaste', catalog, d)).toEqual({ conflictWith: 'Tahin', as: 'alias' })
    expect(validateName('haushaltszwiebel', catalog, d)).toEqual({ conflictWith: 'Zwiebel', as: 'alias' })
  })

  it('lets a free name through', () => {
    expect(validateName('Kichererbse', catalog, d)).toBeNull()
    expect(validateName('  ', catalog, d)).toBeNull()
  })
})

describe('summary and prune', () => {
  it('sums the linked keys and counts aliases of new entries too', () => {
    let d = addEntry(draft(), { name: 'Tahin', plural: null, category: 'saucen_wuerzmittel', aliases: ['Tahini'] })
    d = linkMembers(d, [member('a', 'Haushaltszwiebeln'), member('b', 'Zwiebel')], 'Zwiebel', {
      saveAlias: true,
      catalog,
    })
    const texts = [
      { key: 'a', lines: 4, recipes: 3 },
      { key: 'b', lines: 2, recipes: 2 },
      { key: 'c', lines: 9, recipes: 9 },
    ]
    expect(summary(d, texts)).toEqual({ newEntries: 1, newAliases: 2, lines: 6, recipesUpTo: 5 })
  })

  it('drops links and ignored texts whose key is gone, and counts them', () => {
    let d = linkMembers(draft(), [member('a', 'Salz'), member('b', 'Salz')], 'Salz', { saveAlias: false, catalog })
    d = ignore(d, ['c', 'd'])
    const { draft: pruned, removed } = prune(d, ['a', 'd'])
    expect(removed).toBe(2)
    expect(pruned.links.map((l) => l.key)).toEqual(['a'])
    expect(pruned.ignored).toEqual(['d'])
    expect(prune(pruned, ['a', 'd']).draft).toBe(pruned)
  })
})

describe('storage and JSON', () => {
  it('builds the spec example exactly, in the spec’s key order', () => {
    let d = addEntry(draft(), {
      category: 'saucen_wuerzmittel',
      aliases: ['Tahini', 'Sesampaste'],
      plural: null,
      name: 'Tahin',
    })
    d = linkMembers(d, [member('haushaltszwiebeln', 'Haushaltszwiebeln')], 'Zwiebel', { saveAlias: true, catalog })
    d = linkMembers(d, [member('tahini, hell', 'Tahini', { suffix: 'hell' })], 'Tahin', { saveAlias: true, catalog })
    d = { ...d, links: [...d.links].reverse() }
    d = ignore(d, ['salz und pfeffer'])
    expect(JSON.parse(toJson(d))).toEqual(example)
    expect(toJson(d)).toBe(JSON.stringify(example, null, 2))
  })

  it('stores under a versioned key and reads it back', () => {
    const d = ignore(draft(), ['x'])
    saveDraft(d)
    expect(JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY)!)).toMatchObject({ version: 1, ignored: ['x'] })
    expect(loadDraft()).toEqual(d)
  })

  it.each([
    ['nothing stored', null],
    ['broken JSON', '{'],
    ['another version', JSON.stringify({ ...draft(), version: 2 })],
    ['a wrong shape', JSON.stringify({ ...draft(), links: [{ key: 1 }] })],
  ])('starts empty with %s', (_, raw) => {
    if (raw !== null) localStorage.setItem(DRAFT_STORAGE_KEY, raw)
    expect(loadDraft()).toMatchObject({ version: 1, newEntries: [], newAliases: [], links: [], ignored: [] })
  })
})
