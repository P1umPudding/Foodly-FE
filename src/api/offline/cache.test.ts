import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Recipe } from '../protocol'
import {
  cacheImage,
  cacheRecipe,
  enforceOfflineLimits,
  isRecipePinned,
  listCachedRecipes,
  pickEvictions,
  readCachedImage,
  readCachedRecipe,
} from './cache'
import { clearOfflineStore, sizeOf } from './db'

const ME = 7
const MB = 1_000_000

function recipe(id: number, extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    name: `R${id}`,
    owner: ME,
    mainImage: null,
    images: [],
    sections: [],
    tags: [],
    ...extra,
  } as unknown as Recipe
}

beforeEach(() => clearOfflineStore())

describe('pickEvictions', () => {
  const entry = (key: string, lastOpened: number, bytes: number, pinned = false) => ({ key, lastOpened, bytes, pinned })

  it('drops the least recently opened unpinned ones until the total fits the limit', () => {
    const entries = [entry('a', 1, 40), entry('pin', 0, 40, true), entry('b', 2, 40), entry('c', 3, 40)]
    expect(pickEvictions(entries, 100)).toEqual(['a', 'b'])
    expect(pickEvictions(entries, 160)).toEqual([])
  })

  it('never drops pins, even above the limit', () => {
    expect(pickEvictions([entry('p1', 1, 80, true), entry('p2', 2, 80, true), entry('x', 3, 10)], 50)).toEqual(['x'])
  })

  it('keeps at most maxUnpinned unpinned entries', () => {
    expect(pickEvictions([entry('a', 1, 1), entry('b', 2, 1), entry('c', 3, 1)], 1000, 2)).toEqual(['a'])
  })

  it('has no count limit for null („Alle“), the storage limit still applies', () => {
    const many = Array.from({ length: 600 }, (_, i) => entry(`r${i}`, i + 1, 1))
    expect(pickEvictions(many, 1000, null)).toEqual([])
    expect(pickEvictions(many, 598, null)).toEqual(['r0', 'r1'])
  })

  it('drops filled ones (lastOpened 0) before opened ones, pins never count (#556)', () => {
    const entries = [entry('opened', 5, 1), entry('fill1', 0, 1), entry('pin', 1, 1, true), entry('fill2', 0, 1)]
    expect(pickEvictions(entries, 1000, 1)).toEqual(['fill1', 'fill2'])
    expect(pickEvictions(entries, 3, 2)).toEqual(['fill1'])
  })
})

describe('offline recipe cache', () => {
  it('evicts by the „Rezepte offline“ setting on the next write (#556)', async () => {
    localStorage.setItem('foodly.offline.settings', JSON.stringify({ maxRecipes: 10 }))
    for (let id = 1; id <= 12; id++) await cacheRecipe(ME, recipe(id), { opened: true })
    await enforceOfflineLimits(1000 * MB)
    const ids = (await listCachedRecipes(ME)).map((r) => r.id).sort((a, b) => a - b)
    expect(ids).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    localStorage.clear()
  })

  it('gives a filled recipe lastOpened 0 until it is opened (#556)', async () => {
    await cacheRecipe(ME, recipe(1), { opened: true })
    await cacheRecipe(ME, recipe(2), { filled: true })
    await enforceOfflineLimits(1000 * MB, 1)
    expect((await listCachedRecipes(ME)).map((r) => r.id)).toEqual([1])

    await cacheRecipe(ME, recipe(2), { filled: true })
    await cacheRecipe(ME, recipe(2), { opened: true })
    await enforceOfflineLimits(1000 * MB, 1)
    expect((await listCachedRecipes(ME)).map((r) => r.id)).toEqual([2])
  })

  it('the 51st opened recipe evicts the oldest, pins stay', async () => {
    await cacheRecipe(ME, recipe(0), { opened: true, pinned: true })
    for (let id = 1; id <= 51; id++) await cacheRecipe(ME, recipe(id), { opened: true })
    await enforceOfflineLimits(1000 * MB)

    const ids = (await listCachedRecipes(ME)).map((r) => r.id).sort((a, b) => a - b)
    expect(ids).toHaveLength(51)
    expect(ids).toContain(0)
    expect(ids).not.toContain(1)
    expect(ids).toContain(51)
    expect(await isRecipePinned(ME, 0)).toBe(true)
  })

  it('reopening keeps a recipe from being the oldest', async () => {
    for (let id = 1; id <= 3; id++) await cacheRecipe(ME, recipe(id), { opened: true })
    await cacheRecipe(ME, recipe(1), { opened: true })
    // A sync refresh doesn't count as opening.
    await cacheRecipe(ME, recipe(2, { name: 'neu' }))
    expect(await listCachedRecipes(ME)).toHaveLength(3)
    // Room for about two of them: the least recently opened (2) goes.
    await enforceOfflineLimits(sizeOf(recipe(1)) * 2.5)
    expect((await listCachedRecipes(ME)).map((r) => r.id).sort()).toEqual([1, 3])
  })

  it('a small limit evicts least recently opened unpinned recipes and their images', async () => {
    await cacheImage('h1', { type: 'image/png', data: new ArrayBuffer(600) })
    await cacheImage('h2', { type: 'image/png', data: new ArrayBuffer(600) })
    const image = (id: number, hash: string) => ({ id, hash, name: null })
    await cacheRecipe(ME, recipe(1, { mainImage: image(1, 'h1') }), { opened: true })
    await cacheRecipe(ME, recipe(2, { mainImage: image(2, 'h2') }), { opened: true, pinned: true })
    await cacheRecipe(ME, recipe(3), { opened: true })

    await enforceOfflineLimits(1000)

    expect(await readCachedRecipe(ME, 1)).toBeUndefined()
    expect(await readCachedImage('h1')).toBeUndefined()
    expect(await readCachedRecipe(ME, 2)).toBeDefined()
    expect(await readCachedImage('h2')).toBeDefined()
    expect(await readCachedRecipe(ME, 3)).toBeDefined()
  })

  it('keeps users apart', async () => {
    await cacheRecipe(ME, recipe(1), { opened: true })
    expect(await readCachedRecipe(8, 1)).toBeUndefined()
    expect(await listCachedRecipes(8)).toEqual([])
  })

  it('onlyIfCached never adds an entry', async () => {
    await cacheRecipe(ME, recipe(1), { onlyIfCached: true })
    expect(await readCachedRecipe(ME, 1)).toBeUndefined()
  })
})
