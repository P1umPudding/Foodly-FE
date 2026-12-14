import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedSession } from '../test/auth'
import { ref } from '../test/images'

// STUBBED is fixed when stubs.ts loads, so each case sets the env first and
// imports a fresh module graph.
async function loadAssets(env: { mock: boolean; base?: string }) {
  vi.stubEnv('VITE_MOCK', env.mock ? '1' : '')
  if (env.base) vi.stubEnv('BASE_URL', env.base)
  vi.resetModules()
  return import('./assets')
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('recipe images in REST mode', () => {
  it('serves recipe images from the backend by hash', async () => {
    vi.stubEnv('VITE_API_URL', '/api/v1')
    const { recipeImageSrc } = await loadAssets({ mock: false })
    expect(recipeImageSrc({ id: 1, hash: 'ab12', name: null })).toBe('/api/v1/images/ab12')
  })

  it('encodes the hash', async () => {
    vi.stubEnv('VITE_API_URL', '/api/v1')
    const { recipeImageSrc } = await loadAssets({ mock: false })
    expect(recipeImageSrc({ id: 1, hash: 'a/b', name: null })).toBe('/api/v1/images/a%2Fb')
  })

  it('captions with the image name, falling back to the id', async () => {
    const { imageName } = await loadAssets({ mock: false })
    expect(imageName({ id: 1, hash: 'h1', name: 'Fertiger Teller' })).toBe('Fertiger Teller')
    expect(imageName(ref(7))).toBe('Bild 7')
  })

  it('serves profile pictures from the backend by hash', async () => {
    vi.stubEnv('VITE_API_URL', '/api/v1')
    const { userImageSrc } = await loadAssets({ mock: false })
    expect(userImageSrc('cd34')).toBe('/api/v1/images/cd34')
  })
})

describe('recipe images in mock mode', () => {
  it('keeps the mock asset URLs', async () => {
    const { recipeImageSrc } = await loadAssets({ mock: true })
    expect(recipeImageSrc(ref(1))).toMatch(/\/recipes\/1\.png$/)
    expect(recipeImageSrc(ref(3))).toMatch(/\/recipes\/3\.svg$/)
  })

  it('serves the mock assets under the base path', async () => {
    const { recipeImageSrc } = await loadAssets({ mock: true, base: '/foo/' })
    expect(recipeImageSrc(ref(3))).toBe('/foo/recipes/3.svg')
  })

  it('captions with the image name, falling back to the id', async () => {
    const { imageName } = await loadAssets({ mock: true })
    expect(imageName({ id: 1, hash: 'h1', name: 'Fertiger Teller' })).toBe('Fertiger Teller')
    expect(imageName(ref(7))).toBe('Bild 7')
  })

  it('keeps the public profile pictures', async () => {
    const { userImageSrc } = await loadAssets({ mock: true, base: '/foo/' })
    expect(userImageSrc('cd34')).toBe('/foo/users/cd34.svg')
  })
})

const vegan = { id: 'vegan', svg: 'abc123' }

describe('tag icon URLs', () => {
  it('builds the backend route from VITE_API_URL in REST mode', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example/v1')
    const { tagImageSrc } = await loadAssets({ mock: false })
    expect(tagImageSrc(vegan)).toBe('https://api.example/v1/tags/vegan/icon')
  })

  it('encodes the tag id, which is the tag name', async () => {
    vi.stubEnv('VITE_API_URL', '/api/v1')
    const { tagImageSrc } = await loadAssets({ mock: false })
    expect(tagImageSrc({ id: 'Süß/Sauer', svg: 'x' })).toBe('/api/v1/tags/S%C3%BC%C3%9F%2FSauer/icon')
  })

  it('keeps the public mock file in mock mode', async () => {
    const { tagImageSrc } = await loadAssets({ mock: true, base: '/foo/' })
    expect(tagImageSrc(vegan)).toBe('/foo/tags/abc123.svg')
  })
})

describe('tag icon loading', () => {
  function fetchBlob(blob: Blob) {
    return vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: true, status: 200, blob: async () => blob } as unknown as Response)
  }

  let created: Blob[]
  const originalCreateObjectURL = URL.createObjectURL
  beforeEach(() => {
    created = []
    URL.createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob)
      return `blob:icon-${created.length}`
    })
  })
  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('loads the icon once with the bearer and caches the object URL', async () => {
    const { accessToken } = seedSession()
    const spy = fetchBlob(new Blob(['<svg/>'], { type: 'image/svg+xml' }))
    const { loadTagIcon, peekTagIcon } = await loadAssets({ mock: false })
    expect(peekTagIcon(vegan)).toBeUndefined()
    const [a, b] = await Promise.all([loadTagIcon(vegan), loadTagIcon(vegan)])
    expect(a).toBe('blob:icon-1')
    expect(b).toBe('blob:icon-1')
    expect(await loadTagIcon(vegan)).toBe('blob:icon-1')
    expect(peekTagIcon(vegan)).toBe('blob:icon-1')
    expect(spy).toHaveBeenCalledTimes(1)
    const [url, init] = spy.mock.calls[0]
    expect(String(url)).toMatch(/\/tags\/vegan\/icon$/)
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${accessToken}`)
  })

  it('caches a failed load as null without refetching', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ error: { message: 'Tag has no icon' } }),
    } as unknown as Response)
    const { loadTagIcon, peekTagIcon } = await loadAssets({ mock: false })
    expect(await loadTagIcon(vegan)).toBeNull()
    expect(await loadTagIcon(vegan)).toBeNull()
    expect(peekTagIcon(vegan)).toBeNull()
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('does not request tags without an icon', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    const { loadTagIcon, peekTagIcon } = await loadAssets({ mock: false })
    expect(peekTagIcon({ id: 'Ofen', svg: null })).toBeNull()
    expect(await loadTagIcon({ id: 'Ofen', svg: null })).toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })

  it('types an untyped blob as SVG so <img> renders it', async () => {
    fetchBlob(new Blob(['<svg/>']))
    const { loadTagIcon } = await loadAssets({ mock: false })
    await loadTagIcon(vegan)
    expect(created[0].type).toBe('image/svg+xml')
  })

  it.each(['text/html', 'application/javascript', 'image/gif'])('rejects a %s icon as a failed load', async (type) => {
    fetchBlob(new Blob(['<script>alert(1)</script>'], { type }))
    const { loadTagIcon, peekTagIcon } = await loadAssets({ mock: false })
    expect(await loadTagIcon(vegan)).toBeNull()
    expect(peekTagIcon(vegan)).toBeNull()
    expect(created).toEqual([])
  })

  it('rejects an untyped body that is no SVG', async () => {
    fetchBlob(new Blob(['<html><script>alert(1)</script></html>']))
    const { loadTagIcon } = await loadAssets({ mock: false })
    expect(await loadTagIcon(vegan)).toBeNull()
    expect(created).toEqual([])
  })

  it('recognises an untyped SVG behind an XML declaration and a comment', async () => {
    fetchBlob(new Blob(['<?xml version="1.0"?>\n<!-- icon -->\n<svg xmlns="http://www.w3.org/2000/svg"></svg>']))
    const { loadTagIcon } = await loadAssets({ mock: false })
    expect(await loadTagIcon(vegan)).toBe('blob:icon-1')
    expect(created[0].type).toBe('image/svg+xml')
  })

  it('keeps raster icons with their own type', async () => {
    fetchBlob(new Blob(['x'], { type: 'image/PNG; charset=binary' }))
    const { loadTagIcon } = await loadAssets({ mock: false })
    expect(await loadTagIcon(vegan)).toBe('blob:icon-1')
    expect(created[0].type).toBe('image/png')
  })

  it('serves the public file synchronously in mock mode', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    const { loadTagIcon, peekTagIcon } = await loadAssets({ mock: true })
    expect(peekTagIcon(vegan)).toMatch(/\/tags\/abc123\.svg$/)
    expect(await loadTagIcon(vegan)).toMatch(/\/tags\/abc123\.svg$/)
    expect(spy).not.toHaveBeenCalled()
  })

  it('reports a broken mock image as no icon', async () => {
    const { markTagIconBroken, peekTagIcon } = await loadAssets({ mock: true })
    markTagIconBroken(vegan)
    expect(peekTagIcon(vegan)).toBeNull()
  })
})
