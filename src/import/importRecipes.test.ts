import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '../api/http'
import type { CreateRecipe, ImageRef, Recipe } from '../api/protocol'
import { importRecipes, OFFLINE_TEXT, UNCLEAR_TEXT } from './importRecipes'
import type { FileRecipe } from './recipeFile'

const file = (name: string, more: Partial<FileRecipe> = {}): FileRecipe => ({
  name,
  images: [],
  imageUrl: null,
  toImport: () => ({ draft: { name }, info: { kind: 'file' } }),
  ...more,
})
const photo = () => Promise.resolve(new Blob(['x']))
const ref = (id: number): ImageRef => ({ id, hash: `h${id}`, name: null })

function mocks() {
  let id = 0
  return {
    createRecipe: vi.fn((_: CreateRecipe) => Promise.resolve({ id: 1 } as Recipe)),
    uploadImage: vi.fn((_: Blob) => Promise.resolve(ref(++id))),
    importImage: vi.fn((_: string) => Promise.resolve(ref(++id))),
    deleteImage: vi.fn(() => Promise.resolve()),
  }
}

function run(recipes: FileRecipe[], over: Partial<ReturnType<typeof mocks>> = {}, isOffline = () => false) {
  const target = { ...mocks(), ...over }
  const controller = new AbortController()
  const onProgress = vi.fn()
  const outcome = importRecipes({
    recipes,
    catalog: { tags: [], ingredients: [] },
    target,
    isOffline,
    onProgress,
    signal: controller.signal,
  })
  return { outcome, target, controller, onProgress }
}

afterEach(() => vi.useRealTimers())

describe('importRecipes', () => {
  it('creates one after another with their images, the first as the main one', async () => {
    const { outcome, target, onProgress } = run([file('Eins', { images: [photo, photo] }), file('Zwei')])
    expect(await outcome).toEqual({ imported: 2, missingImages: 0, failed: [], remaining: [] })
    expect(target.createRecipe.mock.calls[0][0]).toMatchObject({ name: 'Eins', mainImage: 1, images: [2] })
    expect(onProgress.mock.calls).toEqual([[0], [1], [2]])
  })

  it('goes on after a failure and names it', async () => {
    const createRecipe = vi.fn((body: CreateRecipe) =>
      body.name === 'Eins'
        ? Promise.reject(new ApiError('Titel zu lang', 422, 'X', true))
        : Promise.resolve({} as Recipe),
    )
    const one = file('Eins', { images: [photo] })
    const { outcome, target } = run([one, file('Zwei')], { createRecipe })
    expect(await outcome).toMatchObject({ imported: 1, failed: [{ recipe: one, message: 'Titel zu lang' }] })
    // Its upload belongs to no recipe.
    expect(target.deleteImage).toHaveBeenCalledWith('h1')
  })

  it('creates a recipe without an image that is missing or refused, but not when the connection is gone', async () => {
    const uploadImage = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('zu groß', 413))
      .mockRejectedValueOnce(new NetworkError(null))
    const missing = file('Eins', { images: [() => Promise.resolve(null), photo] })
    const { outcome, target } = run([missing, file('Zwei', { images: [photo] })], { uploadImage })
    expect(await outcome).toMatchObject({
      imported: 1,
      missingImages: 2,
      failed: [{ message: expect.any(String) as string }],
    })
    expect(target.createRecipe.mock.calls.map(([body]) => body.name)).toEqual(['Eins'])
  })

  it('creates a recipe whose web image is gone', async () => {
    const importImage = vi.fn().mockRejectedValue(new ApiError('nicht erreichbar', 502))
    const { outcome } = run([file('Eins', { imageUrl: 'https://example.org/a.jpg' })], { importImage })
    expect(await outcome).toMatchObject({ imported: 1, missingImages: 1 })
  })

  it('waits when the server slows it down', async () => {
    vi.useFakeTimers()
    const createRecipe = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('zu viele Anfragen', 429))
      .mockResolvedValue({ id: 1 })
    const { outcome } = run([file('Eins')], { createRecipe })
    await vi.advanceTimersByTimeAsync(5000)
    expect(await outcome).toMatchObject({ imported: 1, failed: [] })
    expect(createRecipe).toHaveBeenCalledTimes(2)
  })

  it.each([new NetworkError(null), new SyntaxError('Unexpected end'), new ApiError('HTTP 504', 504)])(
    'says when it is unclear whether a recipe exists (%s)',
    async (error) => {
      const { outcome } = run([file('Eins')], { createRecipe: vi.fn().mockRejectedValue(error) })
      expect(await outcome).toMatchObject({ failed: [{ message: UNCLEAR_TEXT }] })
    },
  )

  it('sends an image a file lists twice only once', async () => {
    const uploadImage = vi.fn((_: Blob) => Promise.resolve(ref(7)))
    const { outcome, target } = run([file('Eins', { images: [photo, photo] })], { uploadImage })
    expect(await outcome).toMatchObject({ imported: 1, missingImages: 0 })
    expect(target.createRecipe.mock.calls[0][0]).toMatchObject({ mainImage: 7, images: [] })
  })

  it('creates nothing offline', async () => {
    const { outcome, target } = run([file('Eins')], {}, () => true)
    expect((await outcome).failed).toMatchObject([{ message: OFFLINE_TEXT }])
    expect(target.createRecipe).not.toHaveBeenCalled()
  })

  it('an abort lets the create under way finish and leaves the rest', async () => {
    let answer!: (recipe: Recipe) => void
    const createRecipe = vi.fn((_: CreateRecipe) => new Promise<Recipe>((resolve) => (answer = resolve)))
    const rest = [file('Zwei'), file('Drei')]
    const { outcome, controller } = run([file('Eins'), ...rest], { createRecipe })
    await vi.waitFor(() => expect(createRecipe).toHaveBeenCalled())
    controller.abort()
    answer({} as Recipe)
    expect(await outcome).toEqual({ imported: 1, missingImages: 0, failed: [], remaining: rest })
  })

  it('an abort during the images creates nothing and removes them again', async () => {
    const one = file('Eins', { images: [photo, photo] })
    const uploadImage = vi.fn((_: Blob) => {
      controller.abort()
      return Promise.resolve(ref(1))
    })
    const { outcome, controller, target } = run([one], { uploadImage })
    expect(await outcome).toMatchObject({ imported: 0, failed: [], remaining: [one] })
    expect(target.createRecipe).not.toHaveBeenCalled()
    expect(target.deleteImage).toHaveBeenCalledWith('h1')
  })
})
