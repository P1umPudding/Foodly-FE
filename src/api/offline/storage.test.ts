// „Belegter Speicher“ as „Rezepte“ and „Bilder“, and „Nur Bilder löschen“ (#640).
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '..'
import type { Recipe } from '../protocol'
import {
  cacheImage,
  cacheRecipe,
  clearCachedImages,
  offlineRecipeStats,
  readCachedRecipe,
  readCatalog,
  storageBreakdown,
  writeCatalog,
} from './cache'
import type { CachedRecipe } from './cache'
import { clearOfflineStore, offlineEntries, offlineGet, offlineKeys, offlinePut, offlineUsageBytes, sizeOf } from './db'
import { cacheRecipeImages, offlineImageUrl } from './images'
import { syncOffline } from './sync'
import { DEFAULT_OFFLINE_SETTINGS, loadOfflineSettings, saveOfflineSettings } from './settings'

const ME = 7
const ref = (hash: string, id = 0) => ({ id, hash, name: null })
const recipe = (id: number, ...hashes: string[]) =>
  ({
    id,
    name: `R${id}`,
    mainImage: hashes.length ? ref(hashes[0]) : null,
    images: hashes.slice(1).map((h, i) => ref(h, i + 1)),
  }) as unknown as Recipe
const image = (bytes: number) => ({ type: 'image/png', data: new ArrayBuffer(bytes) })
const entry = (id: number) => offlineGet<CachedRecipe>('recipes', `${ME}:${id}`)

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true, images: 'always' })
})

afterEach(() => vi.restoreAllMocks())

describe('storageBreakdown', () => {
  it('counts a shared image once and keeps image bytes out of „Rezepte“; the parts add up to the total', async () => {
    await cacheImage('shared', image(3000))
    await cacheImage('own', image(1000))
    await cacheRecipe(ME, recipe(1, 'shared', 'own'))
    await cacheRecipe(ME, recipe(2, 'shared'))
    await writeCatalog(ME, 'tags', [{ id: 1, name: 'Suppe' }])
    // Each entry's bytes include its images: summed, the shared one would count twice.
    expect((await entry(1))!.bytes).toBe(sizeOf(recipe(1, 'shared', 'own')) + 4000)
    expect((await entry(2))!.bytes).toBe(sizeOf(recipe(2, 'shared')) + 3000)

    const { recipes, images } = await storageBreakdown()
    expect(images).toBe(3000 + 1000 + sizeOf(3000) + sizeOf(1000))
    const entries = await offlineEntries<CachedRecipe>('recipes')
    // Recipe entries by their JSON (no image bytes) plus the catalog.
    expect(recipes).toBe(entries.reduce((n, e) => n + sizeOf(e.value), 0) + sizeOf([{ id: 1, name: 'Suppe' }]))
    expect(recipes).toBeLessThan(4000)
    expect(recipes + images).toBe(await offlineUsageBytes())
  })

  it('backfills the size of an image stored before sizes were kept', async () => {
    await offlinePut('images', 'old', image(2500))
    expect(await offlineGet('meta', 'imageSize:old')).toBeUndefined()

    expect((await storageBreakdown()).images).toBe(2500)
    expect(await offlineGet('meta', 'imageSize:old')).toBe(2500)
    // From now on its size entry counts with the images.
    expect((await storageBreakdown()).images).toBe(2500 + sizeOf(2500))
  })
})

describe('„Nur Bilder löschen“', () => {
  it('empties only the images, re-measures every recipe and keeps catalogs', async () => {
    await cacheImage('a', image(3000))
    await cacheRecipe(ME, recipe(1, 'a'))
    await writeCatalog(ME, 'tags', [])
    await clearCachedImages()

    expect(await offlineKeys('images')).toEqual([])
    expect(await offlineGet('meta', 'imageSize:a')).toBeUndefined()
    expect(await readCachedRecipe(ME, 1)).toEqual(recipe(1, 'a'))
    expect(await readCatalog(ME, 'tags')).toEqual([])
    expect((await entry(1))!.bytes).toBe(sizeOf(recipe(1, 'a')))
    expect((await offlineRecipeStats(ME)).totalBytes).toBe(sizeOf(recipe(1, 'a')))
    expect((await storageBreakdown()).images).toBe(0)
  })

  it('foodly.offline.clearImages: images off, queue kept, limits applied again', async () => {
    saveOfflineSettings({ ...loadOfflineSettings(), maxRecipes: 10 })
    await cacheImage('a', image(3000))
    for (let id = 1; id <= 12; id++) await cacheRecipe(ME, recipe(id, 'a'))
    const queued = [{ kind: 'update', id: 1 }]
    await offlinePut('queue', String(ME), queued)

    await foodly.offline.clearImages()

    expect(loadOfflineSettings().images).toBe('off')
    expect(await offlineGet('queue', String(ME))).toEqual(queued)
    expect(await offlineKeys('images')).toEqual([])
    // The limit ran again: 11 unpinned (1 counts as pinned, its change waits) are over „Rezepte offline behalten“,
    // so the oldest unpinned one goes.
    const stats = await offlineRecipeStats(ME)
    expect(stats.ids.size).toBe(11)
    expect(stats.ids.has(1)).toBe(true)
    expect(stats.ids.has(2)).toBe(false)
    expect(stats.totalBytes).toBe([...stats.ids].reduce((n, id) => n + sizeOf(recipe(id, 'a')), 0))
  })

  it('a later sync stores no images, and one still on the wire when it ran is dropped', async () => {
    let release: () => void = () => {}
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(new Response(new Uint8Array(600), { headers: { 'Content-Type': 'image/png' } }))
        }),
    )
    const inFlight = cacheRecipeImages(recipe(1, 'late'))
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce())
    await foodly.offline.clearImages()
    release()
    await inFlight
    expect(await offlineKeys('images')).toEqual([])

    await cacheRecipe(ME, recipe(2, 'next'), { opened: true })
    expect(await syncOffline(ME, { getRecipe: async (id) => recipe(id, 'next'), catalogs: {} })).toBe('done')
    expect(fetchSpy).toHaveBeenCalledOnce()
    expect(await offlineKeys('images')).toEqual([])
  })

  it('puts the previous mode back when the clear fails', async () => {
    await cacheImage('a', image(3000))
    vi.spyOn(IDBObjectStore.prototype, 'clear').mockImplementationOnce(() => {
      throw new Error('kaputt')
    })
    await expect(foodly.offline.clearImages()).rejects.toThrow('kaputt')
    expect(loadOfflineSettings().images).toBe('always')
    expect(await offlineKeys('images')).toEqual(['a'])
  })

  it('drops the in-memory copies, so offline the placeholder shows', async () => {
    await cacheImage('a', {
      type: 'image/png',
      data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer,
    })
    URL.createObjectURL ??= () => 'blob:x'
    URL.revokeObjectURL ??= () => {}
    expect(await offlineImageUrl('a')).not.toBeNull()
    await foodly.offline.clearImages()
    expect(await offlineImageUrl('a')).toBeNull()
  })
})
