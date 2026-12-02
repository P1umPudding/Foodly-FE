// measure() takes image sizes from `meta` (#420); separate file because every export of ./db is spied on here.
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Recipe } from '../protocol'
import { cacheImage, cacheRecipe, claimOfflineCache, type CachedRecipe } from './cache'
import { clearOfflineStore, offlineGet, offlinePut, sizeOf } from './db'

vi.mock('./db', { spy: true })

const ME = 7
const image = (hash: string) => ({ id: 1, hash, name: null })
const withImage = (hash: string) => ({ id: 1, name: 'R1', mainImage: image(hash), images: [] }) as unknown as Recipe
const imageReads = () => vi.mocked(offlineGet).mock.calls.filter(([store]) => store === 'images')

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  vi.mocked(offlineGet).mockClear()
})

describe('measuring a cached recipe', () => {
  it('counts its images from their stored size without reading them', async () => {
    await cacheImage('h1', { type: 'image/png', data: new ArrayBuffer(600) })
    const recipe = withImage('h1')

    await cacheRecipe(ME, recipe, { opened: true })

    expect(imageReads()).toEqual([])
    const entry = await offlineGet<CachedRecipe>('recipes', `${ME}:1`)
    expect(entry?.bytes).toBe(sizeOf(recipe) + 600)
  })

  it('still reads an image stored before its size was kept', async () => {
    await offlinePut('images', 'old', { type: 'image/png', data: new ArrayBuffer(400) })
    const recipe = withImage('old')

    await cacheRecipe(ME, recipe, { opened: true })

    expect(imageReads()).toEqual([['images', 'old']])
    expect((await offlineGet<CachedRecipe>('recipes', `${ME}:1`))?.bytes).toBe(sizeOf(recipe) + 400)
  })

  it('counts a missing image as 0', async () => {
    const recipe = withImage('none')
    await cacheRecipe(ME, recipe, { opened: true })
    expect((await offlineGet<CachedRecipe>('recipes', `${ME}:1`))?.bytes).toBe(sizeOf(recipe))
  })
})

describe('offline store owner (web)', () => {
  it('stays in localStorage under its plain key', async () => {
    await claimOfflineCache(ME)
    expect(localStorage.getItem('foodly.offline.owner')).toBe(String(ME))
  })
})
