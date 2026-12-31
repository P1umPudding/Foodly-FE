import { afterEach, describe, expect, it, vi } from 'vitest'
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

describe('tag icons', () => {
  const emoji = { id: 'Vegan~fluent:1f331' }

  it('is at once the public file of an emoji, under the base path', async () => {
    const { loadTagIcon, peekTagIcon } = await loadAssets({ mock: false, base: '/foo/' })
    expect(peekTagIcon(emoji)).toBe('/foo/tag-icons/fluent/1f331.svg')
    expect(await loadTagIcon(emoji)).toBe('/foo/tag-icons/fluent/1f331.svg')
  })

  it('requests nothing for a tag without a symbol or with an old operator one (#973)', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    const { loadTagIcon, peekTagIcon } = await loadAssets({ mock: false })
    const hash = 'ab'.repeat(32)
    const old = { id: `Portionen~svg:${hash}`, name: 'Portionen', icon: `svg:${hash}`, svg: hash }
    for (const tag of [{ id: 'Ofen' }, { id: 'Vegan', svg: hash }, old, { id: old.id }]) {
      expect(peekTagIcon(tag)).toBeNull()
      expect(await loadTagIcon(tag)).toBeNull()
    }
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('reports a broken file as no icon', async () => {
    const { markTagIconBroken, peekTagIcon } = await loadAssets({ mock: true })
    markTagIconBroken(emoji)
    expect(peekTagIcon(emoji)).toBeNull()
  })
})

// Images become object URLs in the app's origin, so only known image types may (#498).
describe('imageType', () => {
  const bytes = (text: string) => new TextEncoder().encode(text)

  it.each(['text/html', 'application/javascript', 'image/gif'])('rejects %s', async (type) => {
    const { imageType } = await loadAssets({ mock: false })
    expect(imageType(type, bytes('<svg/>'), { svg: true })).toBeNull()
  })

  it('takes a raster type as it is, an SVG only where the caller allows it', async () => {
    const { imageType } = await loadAssets({ mock: false })
    expect(imageType('image/PNG; charset=binary', bytes('x'))).toBe('image/png')
    expect(imageType('image/svg+xml', bytes('<svg/>'))).toBeNull()
    expect(imageType('image/svg+xml', bytes('<svg/>'), { svg: true })).toBe('image/svg+xml')
  })

  it('recognises an untyped SVG, also behind an XML declaration and a comment, and no other markup', async () => {
    const { imageType } = await loadAssets({ mock: false })
    const svg = '<?xml version="1.0"?>\n<!-- icon -->\n<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    expect(imageType('', bytes(svg), { svg: true })).toBe('image/svg+xml')
    expect(imageType('', bytes('<html><script>alert(1)</script></html>'), { svg: true })).toBeNull()
  })
})
