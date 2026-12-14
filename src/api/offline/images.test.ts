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

  it.each(['image/svg+xml', 'text/html', ''])('does not store an image of type %j', async (type) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response('<svg onload="alert(1)"/>', { headers: type ? { 'Content-Type': type } : {} }),
    )
    await cacheRecipeImages(recipe('evil'))
    expect(cacheImage).not.toHaveBeenCalled()
    expect(await offlineKeys('images')).toEqual([])
  })
})

describe('offlineImageUrl', () => {
  it('makes no object URL for a stored copy of a non-raster type', async () => {
    await cacheImage('old-svg', { type: 'image/svg+xml', data: new ArrayBuffer(4) })
    const create = (URL.createObjectURL = vi.fn(() => 'blob:x'))
    expect(await offlineImageUrl('old-svg')).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })

  it('makes one for a stored raster image', async () => {
    await cacheImage('jpg', { type: 'image/jpeg', data: new ArrayBuffer(4) })
    const create = (URL.createObjectURL = vi.fn((_: Blob) => 'blob:jpg'))
    expect(await offlineImageUrl('jpg')).toBe('blob:jpg')
    expect(create.mock.calls[0][0].type).toBe('image/jpeg')
  })
})
