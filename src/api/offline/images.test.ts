// Which images cacheRecipeImages fetches (#420): existence from the image keys, never by reading a stored image.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Recipe } from '../protocol'
import { cacheImage, readCachedImage } from './cache'
import { clearOfflineStore, offlineGet, offlineKeys } from './db'
import { cacheRecipeImages, offlineImageUrl } from './images'

vi.mock('./cache', { spy: true })
vi.mock('./db', { spy: true })
vi.mock('./settings', () => ({ loadOfflineSettings: () => ({ images: 'always' }) }))
vi.mock('../../native/network', () => ({ connectionType: async () => 'wifi' }))

const image = (id: number, hash: string) => ({ id, hash, name: null })
const recipe = (...hashes: string[]) =>
  ({ id: 1, name: 'R1', mainImage: null, images: hashes.map((h, i) => image(i, h)) }) as unknown as Recipe

beforeEach(async () => {
  await clearOfflineStore()
  vi.mocked(readCachedImage).mockClear()
  vi.mocked(cacheImage).mockClear()
  vi.mocked(offlineGet).mockClear()
})

afterEach(() => vi.restoreAllMocks())

describe('cacheRecipeImages', () => {
  it('fetches only the images not stored yet, without reading the stored ones', async () => {
    await cacheImage('have', { type: 'image/png', data: new ArrayBuffer(10) })
    vi.mocked(cacheImage).mockClear()
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(new Uint8Array(600), { headers: { 'Content-Type': 'image/jpeg' } }))

    await cacheRecipeImages(recipe('have', 'new'))

    expect(fetchSpy).toHaveBeenCalledOnce()
    expect(readCachedImage).not.toHaveBeenCalled()
    expect(vi.mocked(offlineGet).mock.calls.filter(([store]) => store === 'images')).toEqual([])
    expect(vi.mocked(cacheImage).mock.calls.map(([hash]) => hash)).toEqual(['new'])
    expect((await offlineKeys('images')).sort()).toEqual(['have', 'new'])
  })

  it('fetches an image named twice in one recipe only once', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(new Uint8Array(600), { headers: { 'Content-Type': 'image/jpeg' } }))
    await cacheRecipeImages(recipe('same', 'same'))
    expect(fetchSpy).toHaveBeenCalledOnce()
  })

  const respond = (body: BodyInit, type: string | null) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const res = new Response(body)
      // new Response() types a string body text/plain itself; null stands for a response without Content-Type.
      if (type === null) res.headers.delete('Content-Type')
      else res.headers.set('Content-Type', type)
      return res
    })
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])

  it.each(['image/svg+xml', 'text/html', 'text/plain'])('does not store an image of type %s', async (type) => {
    respond('<svg onload="alert(1)"/>', type)
    await cacheRecipeImages(recipe('evil'))
    expect(cacheImage).not.toHaveBeenCalled()
    expect(await offlineKeys('images')).toEqual([])
  })

  it.each([null, 'application/octet-stream'])('recognises an untyped (%s) PNG by its bytes', async (type) => {
    respond(PNG, type)
    await cacheRecipeImages(recipe('png'))
    expect((await readCachedImage('png'))?.type).toBe('image/png')
  })

  it('does not store an untyped SVG', async () => {
    respond('<svg xmlns="http://www.w3.org/2000/svg"/>', null)
    await cacheRecipeImages(recipe('svg'))
    expect(await offlineKeys('images')).toEqual([])
  })
})

describe('offlineImageUrl', () => {
  const originalCreateObjectURL = URL.createObjectURL
  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL
  })

  it('makes no object URL for a stored copy of a non-raster type', async () => {
    await cacheImage('old-svg', { type: 'image/svg+xml', data: new ArrayBuffer(4) })
    const create = (URL.createObjectURL = vi.fn(() => 'blob:x'))
    expect(await offlineImageUrl('old-svg')).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })

  it('makes one for a stored raster image, also an untyped one stored before the check', async () => {
    await cacheImage('jpg', { type: 'image/jpeg', data: new ArrayBuffer(4) })
    await cacheImage('old-untyped', { type: '', data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer })
    const create = (URL.createObjectURL = vi.fn((_: Blob) => 'blob:img'))
    expect(await offlineImageUrl('jpg')).toBe('blob:img')
    expect(await offlineImageUrl('old-untyped')).toBe('blob:img')
    expect(create.mock.calls.map(([blob]) => blob.type)).toEqual(['image/jpeg', 'image/jpeg'])
  })
})
