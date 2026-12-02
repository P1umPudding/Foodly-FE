// Which images cacheRecipeImages fetches (#420): existence from the image keys, never by reading a stored image.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Recipe } from '../protocol'
import { cacheImage, readCachedImage } from './cache'
import { clearOfflineStore, offlineGet, offlineKeys } from './db'
import { cacheRecipeImages } from './images'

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
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new Uint8Array(600)))

    await cacheRecipeImages(recipe('have', 'new'))

    expect(fetchSpy).toHaveBeenCalledOnce()
    expect(readCachedImage).not.toHaveBeenCalled()
    expect(vi.mocked(offlineGet).mock.calls.filter(([store]) => store === 'images')).toEqual([])
    expect(vi.mocked(cacheImage).mock.calls.map(([hash]) => hash)).toEqual(['new'])
    expect((await offlineKeys('images')).sort()).toEqual(['have', 'new'])
  })

  it('fetches an image named twice in one recipe only once', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new Uint8Array(600)))
    await cacheRecipeImages(recipe('same', 'same'))
    expect(fetchSpy).toHaveBeenCalledOnce()
  })
})
