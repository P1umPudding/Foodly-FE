import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadIconCategories, loadIconCategory, resetIconCatalog } from './tagIcons'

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
