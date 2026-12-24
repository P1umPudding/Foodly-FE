import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import chefkoch from './fixtures/chefkoch.html?raw'
import graph from './fixtures/graph.json?raw'
import none from './fixtures/none.html?raw'
import { MAX_TEXT_BYTES, MAX_ZIP_BYTES, readRecipeFile } from './recipeFile'

const schema = (name: string, more: object = {}) => ({ '@type': 'Recipe', name, ...more })
const json = (value: unknown) => new Blob([JSON.stringify(value)])
const zip = (files: Record<string, unknown>) =>
  new Blob([
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([path, value]) => [
          path,
          value instanceof Uint8Array ? value : strToU8(JSON.stringify(value)),
        ]),
      ),
    ) as Uint8Array<ArrayBuffer>,
  ])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 9])
const names = async (file: Blob) => (await readRecipeFile(file)).map((r) => r.name)
const catalog = { tags: [], ingredients: [], me: 1 }

// Size and content without the memory for it.
const sized = (file: Blob, size: number) => Object.defineProperty(file, 'size', { value: size })

describe('readRecipeFile', () => {
  it.each([
    ['one object', json(schema('Eins')), ['Eins']],
    ['an array', json([schema('Eins'), schema('Zwei')]), ['Eins', 'Zwei']],
    ['a @graph', json({ '@graph': [{ '@type': 'WebSite' }, schema('Eins'), schema('Zwei')] }), ['Eins', 'Zwei']],
    ['two identical recipes, both wanted', json([schema('Eins'), schema('Eins')]), ['Eins', 'Eins']],
    ['a byte order mark', new Blob(['\uFEFF', JSON.stringify(schema('Eins'))]), ['Eins']],
  ])('schema.org JSON: %s', async (_, file, expected) => {
    expect(await names(file)).toEqual(expected)
  })

  it('reads a saved web page like the URL import: known tags only, no advertising text', async () => {
    const [recipe] = await readRecipeFile(new Blob([chefkoch]))
    expect(recipe.name).toBe('Spaghetti Carbonara')
    expect(recipe.imageUrl).toMatch(/^https:/)
    const { draft } = recipe.toImport(catalog)
    expect(draft.tags).toEqual([])
    expect(draft.notes?.map((n) => n.text).join()).toContain('Weitere Stichworte')
    expect(await names(new Blob([graph]))).toHaveLength(1)
  })

  it('counts a recipe a page carries twice once, and reads pages that are not UTF-8', async () => {
    const block = `<script type="application/ld+json">${JSON.stringify(schema('Käse'))}</script>`
    const latin1 = Uint8Array.from(`<html>${block}${block}</html>`, (c) => c.charCodeAt(0))
    expect(await names(new Blob([latin1]))).toEqual(['Käse'])
  })

  it('schema.org ZIP: images by relative path, also in a folder, missing and damaged ones are null', async () => {
    const image = ['./images/a%20b.jpg', 'images/weg.jpg', 'images/text.jpg', 'data:image/png;base64,AA', '/etc/x.jpg']
    const file = zip({
      '__MACOSX/recipes.json/._x': {},
      'Export/recipes.json': [schema('Eins', { image })],
      'Export/images/a b.jpg': JPEG,
      'Export/images/text.jpg': strToU8('kein Bild'),
    })
    const [recipe] = await readRecipeFile(file)
    const images = await Promise.all(recipe.images.map((read) => read()))
    expect(images.map((b) => b?.type ?? null)).toEqual(['image/jpeg', null, null])
  })

  it.each([
    ['broken JSON', new Blob(['{"@type": "Recipe", "name":']), 'broken'],
    ['a broken ZIP', new Blob([new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3])]), 'broken'],
    ['a newer Foodly version', json({ format: 'foodly-export', version: 2, recipes: 'anders' }), 'newer-version'],
    ['a damaged Foodly export', json({ format: 'foodly-export', version: 1, recipes: [{}] }), 'broken'],
    ['JSON without a recipe', json({ a: 1 }), 'no-recipe'],
    ['a page without a recipe', new Blob([none]), 'no-recipe'],
    ['a ZIP of something else', zip({ 'brief.json': {} }), 'no-recipe'],
    ['an empty file', new Blob([]), 'no-recipe'],
    ['a ZIP over 500 MB', sized(zip({ 'recipes.json': [] }), MAX_ZIP_BYTES + 1), 'zip-too-large'],
    ['a JSON over 50 MB', sized(json(schema('Eins')), MAX_TEXT_BYTES + 1), 'text-too-large'],
    [
      'a ZIP whose JSON unpacks to over 50 MB',
      zip({ 'recipes.json': new Uint8Array(MAX_TEXT_BYTES + 1) }),
      'text-too-large',
    ],
  ])('says what is wrong with %s', async (_, file, kind) => {
    await expect(readRecipeFile(file)).rejects.toMatchObject({ name: 'RecipeFileError', kind })
  })

  it('takes a ZIP of over 50 MB: that limit is for the recipe data', async () => {
    const files = {
      'recipes.json': strToU8(JSON.stringify(schema('Eins'))),
      'images/a.jpg': new Uint8Array(MAX_TEXT_BYTES),
    }
    const file = new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>])
    expect(file.size).toBeGreaterThan(MAX_TEXT_BYTES)
    expect(await names(file)).toEqual(['Eins'])
  })
})
