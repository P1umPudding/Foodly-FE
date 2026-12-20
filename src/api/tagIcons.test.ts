import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadIconCategories, loadIconCategory, loadIconSearch, matchIcons, resetIconCatalog } from './tagIcons'

const MANIFEST = {
  set: 's1',
  categories: [
    { id: 'essen-trinken', label: 'Essen & Trinken', count: 2, index: 'index/essen-trinken.aa.json' },
    { id: 'leer', label: 'Leer', count: 0, index: 'index/leer.bb.json' },
  ],
  search: 'search.cc.json',
  licenses: 'licenses.json',
}
const FOOD = [{ ref: 'fluent:1f34e', label: 'red apple', labelDe: 'Roter Apfel', sub: 'food-fruit' }]
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

function serve(files: Record<string, unknown>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const path = String(input).replace(/^\/tag-icons\//, '')
    return Promise.resolve(path in files ? json(files[path]) : new Response('', { status: 404 }))
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  resetIconCatalog()
})

describe('tag icon catalogue (#769)', () => {
  it('lists the sections from the manifest, in its order, without empty ones', async () => {
    serve({ 'manifest.json': MANIFEST })
    expect((await loadIconCategories()).map((c) => c.id)).toEqual(['essen-trinken'])
  })

  it('loads a section through its content-hashed index, once', async () => {
    const spy = serve({ 'manifest.json': MANIFEST, 'index/essen-trinken.aa.json': FOOD })
    expect(await loadIconCategory('essen-trinken')).toEqual(FOOD)
    expect(await loadIconCategory('essen-trinken')).toEqual(FOOD)
    expect(spy.mock.calls.map(([url]) => String(url))).toEqual([
      '/tag-icons/manifest.json',
      '/tag-icons/index/essen-trinken.aa.json',
    ])
  })

  it('forgets a failed load, so a retry fetches again', async () => {
    serve({ 'manifest.json': MANIFEST })
    await expect(loadIconCategory('essen-trinken')).rejects.toThrow(/404/)
    vi.restoreAllMocks()
    serve({ 'manifest.json': MANIFEST, 'index/essen-trinken.aa.json': FOOD })
    expect(await loadIconCategory('essen-trinken')).toEqual(FOOD)
  })

  it('forgets a failed manifest too', async () => {
    serve({})
    await expect(loadIconCategories()).rejects.toThrow(/manifest/)
    vi.restoreAllMocks()
    serve({ 'manifest.json': MANIFEST })
    expect(await loadIconCategories()).toHaveLength(1)
  })

  it('rejects an unknown section', async () => {
    serve({ 'manifest.json': MANIFEST })
    await expect(loadIconCategory('gibt-es-nicht')).rejects.toThrow(/no icon category/)
  })
})

describe('icon search (#770)', () => {
  const INDEX = [
    { ref: 'lucide:apple', l: 'apple', k: 'apple fruit food' },
    { ref: 'fluent:1f34e', l: 'Roter Apfel', k: 'red apple apple fruit roter apfel apfel obst' },
    { ref: 'fluent:1f967', l: 'Apfelkuchen', k: 'pie apfelkuchen kuchen' },
    { ref: 'fluent:1f955', l: 'Karotte', k: 'carrot karotte' },
  ]

  it('finds German and English, every word, part of a word too, the names starting with the query first', () => {
    // „Apfel“ as a word of the name before a name starting with it.
    expect(matchIcons(INDEX, 'apfel').map((e) => e.ref)).toEqual(['fluent:1f34e', 'fluent:1f967'])
    expect(matchIcons(INDEX, 'kuchen').map((e) => e.ref)).toEqual(['fluent:1f967'])
    expect(matchIcons(INDEX, 'Apple').map((e) => e.ref)).toEqual(['lucide:apple', 'fluent:1f34e'])
    expect(matchIcons(INDEX, 'roter  apfel').map((e) => e.ref)).toEqual(['fluent:1f34e'])
    expect(matchIcons(INDEX, 'roter apfel')).toEqual(matchIcons(INDEX, ' Roter   Apfel '))
    expect(matchIcons(INDEX, '  ')).toEqual([])
    expect(matchIcons(INDEX, 'xyz')).toEqual([])
  })

  it('loads the index through the manifest, once', async () => {
    const spy = serve({ 'manifest.json': MANIFEST, 'search.cc.json': INDEX })
    expect(await loadIconSearch()).toEqual(INDEX)
    expect(await loadIconSearch()).toEqual(INDEX)
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('forgets a failed index, so a retry fetches again', async () => {
    serve({ 'manifest.json': MANIFEST })
    await expect(loadIconSearch()).rejects.toThrow(/404/)
    vi.restoreAllMocks()
    serve({ 'manifest.json': MANIFEST, 'search.cc.json': INDEX })
    expect(await loadIconSearch()).toEqual(INDEX)
  })
})
