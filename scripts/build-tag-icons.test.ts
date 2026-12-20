// The tag icon build (#767, sprites #793) on a small fixture set; the real build runs only in Vite (dev, build, native).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  lineSymbol,
  parseEmojiTest,
  zipBytes,
} from './build-tag-icons.mjs'
import { iconUrl } from '../src/api/assets'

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

// The symbol a ref's URL points at (#793): the sprite file and the <symbol> with the fragment's id, as <use> finds it.
const symbolOf = (ref: string) => {
  const [file, id] = iconUrl(ref)!
    .replace(/^\/tag-icons\//, '')
    .split('#')
  if (!existsSync(join(outDir, file))) return null
  return read(file).match(new RegExp(`<symbol id="${id}" [^>]*>.*?</symbol>`))?.[0] ?? null
}

describe('line icons (Lucide, Tabler)', () => {
  it('are symbols in one sprite per set and first letter, on 24 / 2 in currentColor, without class, size or Tabler’s bounding box', () => {
    build()
    expect(manifest().sprites).toEqual(['lucide/a.svg', 'lucide/b.svg', 'lucide/c.svg', 'tabler/a.svg', 'tabler/t.svg'])
    expect(read('lucide/a.svg')).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"><symbol id="i-apple" /)
    for (const ref of ['lucide:apple', 'lucide:chef-hat', 'tabler:apple', 'tabler:tools-kitchen']) {
      const symbol = symbolOf(ref)!
      expect(symbol).toContain('stroke="currentColor"')
      expect(symbol).toContain('viewBox="0 0 24 24"')
      expect(symbol).toContain('stroke-width="2"')
      expect(symbol).toContain('fill="none"')
      expect(symbol).not.toMatch(/class=|width="24"|height="24"|xmlns/)
      expect(symbol).not.toContain('M0 0h24v24H0z')
    }
    expect(existsSync(join(outDir, 'lucide/apple.svg'))).toBe(false)
    expect(() =>
      lineSymbol('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path/></svg>', 'Bad_Name'),
    ).toThrow(/no valid ref name/)
  })

  it('every line ref of the indexes is in its sprite under the id iconUrl names', () => {
    build()
    const refs = manifest().categories.flatMap((c) => index(c.id).map((e) => e.ref))
    const line = refs.filter((ref) => !ref.startsWith('fluent:'))
    expect(line.length).toBeGreaterThan(0)
    for (const ref of line) expect(symbolOf(ref), ref).not.toBeNull()
    for (const ref of refs.filter((r) => r.startsWith('fluent:')))
      expect(existsSync(join(outDir, iconUrl(ref)!.replace(/^\/tag-icons\//, ''))), ref).toBe(true)
  })

  it('leaves out Lucide aliases (not in tags.json) and Tabler brands', () => {
    build()
    expect(symbolOf('lucide:alias-bell')).toBeNull()
    expect(symbolOf('tabler:brand-apple')).toBeNull()
    expect(symbolOf('lucide:bell')).not.toBeNull()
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
    expect(search.find((s) => s.ref === 'fluent:1f34e')?.k).toContain('apple') // AC 1 of #770: German and English
    expect(search.find((s) => s.ref === 'tabler:apple')?.k).toBe('apple fruit 3')
    // The name a hit shows (#770): German where CLDR has one.
    const names = search as unknown as { ref: string; l: string }[]
    expect(names.find((s) => s.ref === 'tabler:apple')?.l).toBe('apple')
    expect(names.find((s) => s.ref === 'fluent:1f34e')?.l).toMatch(/apfel/i)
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
    rmSync(join(outDir, 'tabler/t.svg'))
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

  it('abort the build when tag-icons/ would grow the live-update ZIP by more than 4 MB (#793)', () => {
    expect(BUDGETS.zipBytes).toBe(4_000_000)
    expect(() => build({ budgets: { ...BUDGETS, zipBytes: 1000 } })).toThrow(/live-update ZIP/)
    expect(build({ force: true }).zip).toBe(zipBytes(outDir))
  })

  it('estimates the ZIP like `zip -r -X`: headers with the path per entry, the data deflated', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zip-'))
    try {
      writeFileSync(join(dir, 'a.svg'), '<svg/>'.repeat(200))
      const bytes = zipBytes(dir)
      const headers = 76 + 2 * 'tag-icons/a.svg'.length
      expect(bytes).toBeGreaterThan(headers)
      expect(bytes).toBeLessThan(headers + 100) // 1 200 B of repeats deflate to a few dozen
      // A folder is an entry of its own, its files carry its path.
      mkdirSync(join(dir, 'lucide'))
      writeFileSync(join(dir, 'lucide', 'b.svg'), 'x')
      const nested = 76 + 2 * 'tag-icons/lucide/'.length + 76 + 2 * 'tag-icons/lucide/b.svg'.length + 1
      expect(zipBytes(dir)).toBe(bytes + nested)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('cap dist at 15 000 files', () => {
    expect(() => checkDistFiles(15_000)).not.toThrow()
    expect(() => checkDistFiles(15_001)).toThrow(/15000|15 000/)
  })
})
