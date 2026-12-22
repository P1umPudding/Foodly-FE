import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '../api/http'
import type { ImageRef, Recipe } from '../api/protocol'
import { exportRecipes, type ExportFormat, type ExportProgress } from './exportRecipes'
import { isFoodlyExport } from './foodlyFormat'
import { catalog, image, recipe } from './testRecipes'

// 1 and 2 share image 2.
const recipes: Recipe[] = [
  recipe({ id: 1, name: 'Eins', mainImage: image(1), images: [image(2)] }),
  recipe({ id: 2, name: 'Zwei', mainImage: image(2), images: [image(3)] }),
]
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])], { type: 'image/jpeg' })

function run({
  ids = [1, 2],
  format = 'foodly' as ExportFormat,
  images = true,
  getRecipe = (id: number) => Promise.resolve(recipes.find((r) => r.id === id)!),
  getImage = vi.fn((_: ImageRef): Promise<Blob | null> => Promise.resolve(jpeg())),
  onProgress = vi.fn<(p: ExportProgress) => void>(),
  signal = new AbortController().signal,
} = {}) {
  const now = new Date(2026, 11, 22, 23, 30)
  const source = { getRecipe, getImage }
  const result = exportRecipes({ ids, format, images, catalog, userId: 1, source, onProgress, signal, now })
  return { result, getImage, onProgress }
}

const unzip = async (file: Blob) => unzipSync(new Uint8Array(await file.arrayBuffer()))
const json = (data: Uint8Array) => JSON.parse(strFromU8(data)) as unknown

describe('exportRecipes', () => {
  it('Foodly: a ZIP with the JSON and every image exactly once', async () => {
    const { result, getImage } = run()
    const { file, name, ...counts } = await result
    expect(name).toBe('foodly-rezepte-2026-12-22.zip')
    expect(counts).toEqual({ recipes: 2, skippedRecipes: 0, missingImages: 0 })
    const files = await unzip(file)
    expect(Object.keys(files).sort()).toEqual([
      'foodly-export.json',
      'images/hash1.jpg',
      'images/hash2.jpg',
      'images/hash3.jpg',
    ])
    expect([...files['images/hash1.jpg']]).toEqual([0xff, 0xd8, 0xff, 1])
    expect(getImage).toHaveBeenCalledTimes(3)
    const content = json(files['foodly-export.json'])
    if (!isFoodlyExport(content)) throw new Error('not a Foodly export')
    expect(content.recipes.map((r) => r.name)).toEqual(['Eins', 'Zwei'])
    expect(content.recipes[0].mainImage).toEqual(image(1))
  })

  it('Foodly without images: neither files nor references', async () => {
    const { result, getImage } = run({ images: false })
    const files = await unzip((await result).file)
    expect(Object.keys(files)).toEqual(['foodly-export.json'])
    expect(json(files['foodly-export.json'])).toMatchObject({ recipes: [{ mainImage: null, images: [] }, {}] })
    expect(getImage).not.toHaveBeenCalled()
  })

  it('schema.org: recipes.json with relative image paths', async () => {
    const files = await unzip((await run({ format: 'schema' }).result).file)
    expect(Object.keys(files)).toHaveLength(4)
    expect(json(files['recipes.json'])).toMatchObject([
      { '@type': 'Recipe', name: 'Eins', image: ['images/hash1.jpg', 'images/hash2.jpg'] },
      { '@type': 'Recipe', name: 'Zwei', image: ['images/hash2.jpg', 'images/hash3.jpg'] },
    ])
  })

  it('schema.org without images: a plain JSON file', async () => {
    const { file, name } = await run({ format: 'schema', images: false }).result
    expect(name).toBe('foodly-rezepte-2026-12-22.json')
    const list = JSON.parse(await file.text()) as object[]
    expect(list).toHaveLength(2)
    for (const r of list) expect(r).not.toHaveProperty('image')
  })

  it('reports the progress of recipes, then images', async () => {
    const { result, onProgress } = run()
    await result
    const seen = onProgress.mock.calls.map(([p]) => `${p.phase} ${p.done}/${p.total}`)
    expect(seen).toEqual([
      'recipes 0/2',
      'recipes 1/2',
      'recipes 2/2',
      'images 0/3',
      'images 1/3',
      'images 2/3',
      'images 3/3',
    ])
  })

  it('stops loading once aborted', async () => {
    const controller = new AbortController()
    const ids = Array.from({ length: 40 }, (_, i) => i)
    const getRecipe = vi.fn((id: number) => Promise.resolve(recipe({ id })))
    const { result, getImage } = run({
      ids,
      getRecipe,
      signal: controller.signal,
      onProgress: vi.fn((p: ExportProgress) => {
        if (p.done === 12) controller.abort()
      }),
    })
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(getRecipe.mock.calls.length).toBeLessThan(20)
    expect(getImage).not.toHaveBeenCalled()
  })

  it('skips recipes and images that are gone, and says so', async () => {
    const { result } = run({
      getRecipe: (id) => (id === 1 ? Promise.reject(new ApiError('no', 404)) : Promise.resolve(recipes[1])),
      getImage: vi.fn((i: ImageRef) => Promise.resolve(i.id === 3 ? null : jpeg())),
    })
    const { file, ...counts } = await result
    expect(counts).toMatchObject({ recipes: 1, skippedRecipes: 1, missingImages: 1 })
    const files = await unzip(file)
    expect(json(files['foodly-export.json'])).toMatchObject({ recipes: [{ mainImage: image(2), images: [] }] })
  })

  it('fails as a whole when the server or the network does', async () => {
    await expect(run({ getRecipe: () => Promise.reject(new ApiError('down', 500)) }).result).rejects.toThrow('down')
    await expect(run({ getImage: vi.fn(() => Promise.reject(new NetworkError(null))) }).result).rejects.toBeInstanceOf(
      NetworkError,
    )
  })
})
