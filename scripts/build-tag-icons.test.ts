// The tag icon build (#767) on a small fixture set; the real build runs only in Vite (dev, build, native).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  BUDGETS,
  buildTagIcons,
  categoryOf,
  checkBudgets,
  checkDistFiles,
  fluentSlug,
  parseEmojiTest,
} from './build-tag-icons.mjs'

const FIX = join(__dirname, '__fixtures__/tag-icons')
const mapping = JSON.parse(readFileSync(join(__dirname, 'tag-icon-categories.json'), 'utf8'))
const sources = {
  lucideIcons: join(FIX, 'lucide/icons'),
  lucideTags: join(FIX, 'lucide/tags.json'),
  lucideLicense: join(FIX, 'lucide/LICENSE'),
  lucideCategories: join(FIX, 'lucide/categories.json'),
  tablerIcons: join(FIX, 'tabler/outline'),
  tablerMeta: join(FIX, 'tabler/icons.json'),
  tablerLicense: join(FIX, 'tabler/LICENSE'),
  fluentIcons: join(FIX, 'fluent/svg'),
  fluentMeta: join(FIX, 'fluent/metadata.json'),
  fluentLicense: join(FIX, 'fluent/LICENSE'),
  emojiTest: join(FIX, 'emoji-test.txt'),
  cldrDe: join(FIX, 'cldr-de.json'),
  unicodeLicense: join(FIX, 'UNICODE-LICENSE'),
  categories: join(__dirname, 'tag-icon-categories.json'),
  licenses: join(__dirname, '../src/content/licenses.json'),
  versions: [] as string[],
}

let outDir: string
beforeEach(() => {
  outDir = mkdtempSync(join(tmpdir(), 'tag-icons-'))
})
afterEach(() => {
  rmSync(outDir, { recursive: true, force: true })
  rmSync(`${outDir}.stamp`, { force: true })
})

const build = (over: Partial<Parameters<typeof buildTagIcons>[0]> = {}) =>
  buildTagIcons({ sources, outDir, stampFile: `${outDir}.stamp`, ...over })
const read = (file: string) => readFileSync(join(outDir, file), 'utf8')
const manifest = () =>
  JSON.parse(read('manifest.json')) as {
    set: string
    categories: { id: string; label: string; count: number; index: string }[]
    search: string
    licenses: string
  }
const index = (id: string) => {
  const entry = manifest().categories.find((c) => c.id === id)
  return entry
    ? (JSON.parse(read(entry.index)) as { ref: string; label: string; labelDe?: string; sub?: string }[])
    : []
}

describe('line icons (Lucide, Tabler)', () => {
  it('get id="i", a currentColor stroke on 24 / 2, and lose class, size and Tabler’s bounding box', () => {
    build()
    for (const file of ['lucide/apple.svg', 'lucide/chef-hat.svg', 'tabler/apple.svg', 'tabler/tools-kitchen.svg']) {
      const svg = read(file)
      expect(svg).toMatch(/^<svg id="i" /)
      expect(svg).toContain('stroke="currentColor"')
      expect(svg).toContain('viewBox="0 0 24 24"')
      expect(svg).toContain('stroke-width="2"')
      expect(svg).not.toMatch(/class=|width="24"|height="24"/)
      expect(svg).not.toContain('M0 0h24v24H0z')
    }
  })

  it('leaves out Lucide aliases (not in tags.json) and Tabler brands', () => {
    build()
    expect(existsSync(join(outDir, 'lucide/alias-bell.svg'))).toBe(false)
    expect(existsSync(join(outDir, 'tabler/brand-apple.svg'))).toBe(false)
    expect(existsSync(join(outDir, 'lucide/bell.svg'))).toBe(true)
  })
})

describe('Fluent slugs', () => {
  it('are the codepoints without FE0F, sequences joined by „-“', () => {
    expect(fluentSlug('🍎')).toBe('1f34e')
    expect(fluentSlug('👨‍🍳')).toBe('1f468-200d-1f373')
    expect(fluentSlug('❤️')).toBe('2764')
    expect(fluentSlug('2764 FE0F')).toBe('2764')
    expect(fluentSlug('1F468 200D 1F373')).toBe('1f468-200d-1f373')
  })

  it('name the files and refs', () => {
    build()
    expect(existsSync(join(outDir, 'fluent/1f34e.svg'))).toBe(true)
    expect(existsSync(join(outDir, 'fluent/1f468-200d-1f373.svg'))).toBe(true)
    expect(index('essen-trinken')).toContainEqual({
      ref: 'fluent:1f34e',
      label: 'red apple',
      labelDe: 'roter Apfel',
      sub: 'food-fruit',
    })
  })
})

describe('categories', () => {
  it('sort into the picker sections, „Kochen“ included, the rest into „Symbole“', () => {
    build()
    const refs = (id: string) => index(id).map((e) => e.ref)
    expect(refs('essen-trinken')).toEqual(['lucide:apple', 'tabler:apple', 'fluent:1f34e'])
    expect(refs('kochen')).toEqual(['lucide:chef-hat', 'tabler:tools-kitchen', 'fluent:1f374'])
    expect(refs('menschen')).toEqual(['fluent:1f468-200d-1f373'])
    expect(refs('symbole')).toEqual(['lucide:bell'])
    // Order D2, empty sections left out.
    expect(manifest().categories.map((c) => c.id)).toEqual(['essen-trinken', 'kochen', 'menschen', 'symbole'])
  })

  it('fall back to „Symbole“ for anything unmapped', () => {
    expect(categoryOf({ set: 'lucide', name: 'x', categories: ['unknown'] }, mapping)).toBe('symbole')
    expect(categoryOf({ set: 'tabler', name: 'x', categories: [] }, mapping)).toBe('symbole')
    expect(categoryOf({ set: 'fluent', name: 'x', group: 'Component' }, mapping)).toBe('symbole')
    expect(categoryOf({ set: 'fluent', name: 'x', group: 'Food & Drink', subgroup: 'dishware' }, mapping)).toBe(
      'kochen',
    )
  })

  it('read group and subgroup from emoji-test.txt', () => {
    const parsed = parseEmojiTest(readFileSync(sources.emojiTest, 'utf8'))
    expect(parsed.get('1f374')).toEqual({ group: 'Food & Drink', subgroup: 'dishware' })
  })
})

describe('output', () => {
  it('writes a manifest pointing at content-hashed indexes, the search index (en + de) and the licenses', () => {
    build()
    const m = manifest()
    for (const c of m.categories) expect(c.index).toMatch(new RegExp(`^index/${c.id}\\.[0-9a-f]{10}\\.json$`))
    expect(m.search).toMatch(/^search\.[0-9a-f]{10}\.json$/)
    const search = JSON.parse(read(m.search)) as { ref: string; k: string }[]
    expect(search.find((s) => s.ref === 'fluent:1f34e')?.k).toContain('apfel')
    expect(search.find((s) => s.ref === 'tabler:apple')?.k).toBe('apple fruit 3')
    expect((JSON.parse(read(m.licenses)) as { name: string }[]).map((l) => l.name)).toEqual([
      'Lucide',
      'Tabler Icons',
      'Fluent Emoji',
      'Unicode Emoji / CLDR',
    ])
  })

  it('skips a second run without changes, and rebuilds when an input changes', () => {
    expect(build().skipped).toBe(false)
    const stamp = readFileSync(`${outDir}.stamp`, 'utf8')
    expect(existsSync(join(outDir, '.stamp'))).toBe(false)
    expect(build()).toMatchObject({ skipped: true, hash: stamp })
    expect(build({ force: true }).skipped).toBe(false)
    // Output deleted by hand (one icon, or an index): the stamp alone doesn't skip.
    rmSync(join(outDir, 'fluent/1f34e.svg'))
    expect(build().skipped).toBe(false)
    rmSync(join(outDir, JSON.parse(read('manifest.json')).categories[0].index))
    expect(build().skipped).toBe(false)
    expect(build().skipped).toBe(true)
    const changed = join(outDir, '..', `${outDir.split('/').pop()}-cldr.json`)
    writeFileSync(changed, JSON.stringify({ '🍎': { tts: 'Apfel', k: [] } }))
    try {
      expect(build({ sources: { ...sources, cldrDe: changed } }).skipped).toBe(false)
    } finally {
      rmSync(changed)
    }
  })
})

describe('budgets', () => {
  it('abort the build when an index or the icons are too big', () => {
    expect(() => build({ budgets: { ...BUDGETS, categoryGzipBytes: 10 } })).toThrow(/category .* gzip/)
    expect(() => build({ budgets: { ...BUDGETS, searchGzipBytes: 10 } })).toThrow(/search index/)
    expect(() => build({ budgets: { ...BUDGETS, iconBytes: 10 } })).toThrow(/tag-icons\//)
    expect(() => checkBudgets({ iconBytes: 1, searchGzip: 1, categoryGzip: { a: 1 } })).not.toThrow()
  })

  it('cap dist at 15 000 files', () => {
    expect(() => checkDistFiles(15_000)).not.toThrow()
    expect(() => checkDistFiles(15_001)).toThrow(/15000|15 000/)
  })
})
