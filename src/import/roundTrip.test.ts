// Export (#646) → import (#647): the same recipe comes out, in both formats.
import { describe, expect, it, vi } from 'vitest'
import type { CreateRecipe, ImageRef, Ingredient, Recipe, Tag } from '../api/protocol'
import { toCreateRecipe, toDraft } from '../editor/draft'
import { exportRecipes, type ExportFormat } from '../export/exportRecipes'
import { catalog as exportCatalog, image, recipe as fixture } from '../export/testRecipes'
import { foodlyExport, toExportedRecipe } from '../export/foodlyFormat'
import { importRecipes } from './importRecipes'
import { readRecipeFile } from './recipeFile'

const tag = (id: string): Tag => ({ id, svg: null })
const SAME_SERVER = {
  tags: [tag('Vegan'), tag('Suppe~fluent:1f372')],
  ingredients: [{ id: 7, name: 'Linse' }] as Ingredient[],
  me: 1 as number | null,
}
const jpeg = (n: number) => new Blob([new Uint8Array([0xff, 0xd8, 0xff, n])], { type: 'image/jpeg' })

// Uploading the same bytes gives the same image, as on the server.
const uploadImage = async (file: Blob): Promise<ImageRef> => image(new Uint8Array(await file.arrayBuffer())[3])

async function roundTrips(recipes: Recipe[], format: ExportFormat, catalog = SAME_SERVER) {
  const { file } = await exportRecipes({
    ids: recipes.map(({ id }) => id),
    format,
    images: true,
    catalog: { ...exportCatalog, ingredients: { 7: { id: 7, name: 'Linse' } as Ingredient } },
    userId: 1,
    source: {
      getRecipe: (id) => Promise.resolve(recipes.find((r) => r.id === id)!),
      getImage: ({ id }) => Promise.resolve(jpeg(id)),
    },
    onProgress: () => {},
    signal: new AbortController().signal,
  })
  return importFile(file, recipes.length, catalog)
}

async function importFile(file: Blob, count: number, catalog = SAME_SERVER) {
  let id = 100
  const createRecipe = vi.fn((_: CreateRecipe) => Promise.resolve({ id: id++ } as Recipe))
  const rateImported = vi.fn((_id: number, _rating: number) => Promise.resolve())
  const outcome = await importRecipes({
    recipes: await readRecipeFile(file),
    catalog,
    target: { createRecipe, uploadImage, importImage: vi.fn(), deleteImage: vi.fn(), rateImported },
    isOffline: () => false,
    onProgress: () => {},
    signal: new AbortController().signal,
  })
  expect(outcome).toEqual({
    imported: count,
    missingImages: 0,
    missingRatings: 0,
    failed: [],
    remaining: [],
  })
  return { bodies: createRecipe.mock.calls.map(([body]) => body), ratings: rateImported.mock.calls }
}
const roundTrip = async (recipe: Recipe, format: ExportFormat, catalog = SAME_SERVER): Promise<CreateRecipe> =>
  (await roundTrips([recipe], format, catalog)).bodies[0]
const asCreated = (recipe: Recipe): CreateRecipe => toCreateRecipe(toDraft(recipe))

// Files as written before #971 and #972, with the fields recipes had then.
it.each([
  ['a text', { time: 'über Nacht', nutrition: { kcal: 650, fat: 28, carbs: 70, protein: 27 } }],
  ['null', { time: null, nutrition: null }],
  ['none, and a broken nutrition', { nutrition: { kcal: 'viel' } }],
])('Foodly: ignores the old fields of a file, time %s', async (_, old) => {
  const recipe = fixture({ mainImage: null, images: [] })
  const recipes = [{ ...toExportedRecipe(recipe, 1), ...old }]
  const file = new Blob([JSON.stringify({ ...foodlyExport([], new Date()), recipes })])
  const [body] = (await importFile(file, 1)).bodies
  expect(body).toEqual(asCreated(recipe))
  expect(body).not.toHaveProperty('time')
  expect(body).not.toHaveProperty('nutrition')
})

describe('round trip', () => {
  it('Foodly: everything, with the own rating (#831)', async () => {
    const recipe = fixture()
    // User 23's rating never left the server.
    expect(await roundTrips([recipe], 'foodly')).toEqual({ bodies: [asCreated(recipe)], ratings: [[100, 4]] })
  })

  it('Foodly: several recipes keep their own ratings', async () => {
    const recipes = [
      fixture({ id: 5, rating: [{ user: 1, rating: 2.25 }] }),
      fixture({ id: 6, rating: [{ user: 23, rating: 3 }] }),
      fixture({ id: 7, rating: [{ user: 1, rating: 5 }] }),
    ]
    expect((await roundTrips(recipes, 'foodly')).ratings).toEqual([
      [100, 2.25],
      [102, 5],
    ])
  })

  it.each([2, null])('Foodly: another user’s rating is left out (signed in: %s)', async (me) => {
    expect((await roundTrips([fixture()], 'foodly', { ...SAME_SERVER, me })).ratings).toEqual([])
  })

  it('schema.org: no rating', async () => {
    expect((await roundTrips([fixture()], 'schema')).ratings).toEqual([])
  })

  it('Foodly: a size in words stays', async () => {
    const recipe = fixture({ sizeNumber: null, sizeText: '26 cm Springform' })
    expect(await roundTrip(recipe, 'foodly')).toEqual(asCreated(recipe))
  })

  it('Foodly on another server: names count, not ids', async () => {
    const body = await roundTrip(
      fixture({ tags: ['Vegan', 'Suppe~fluent:1f372', `Eigen~svg:${'a'.repeat(64)}`] }),
      'foodly',
      {
        tags: [tag('vegan'), tag('Suppe')],
        ingredients: [
          { id: 7, name: 'Zucker' },
          { id: 99, name: 'Hülsenfrucht', aliases: ['Linse'] },
        ] as Ingredient[],
        me: 1,
      },
    )
    // „Suppe“ with its symbol stays a tag of its own; the operator's symbol doesn't exist here.
    expect(body.tags).toEqual(['vegan', 'Suppe~fluent:1f372', 'Eigen'])
    expect(body.name).toBe('Linsen {vegan}')
    expect(body.sections[0].ingredients.map(({ ingredient, text }) => [ingredient, text])).toEqual([
      [99, 'rot'],
      [null, '{vegan} Brühe'],
    ])
  })

  it('Foodly: the alias a line shows stays where the entry has it, else what this catalog calls it (#608)', async () => {
    const recipe = fixture()
    recipe.sections[0].ingredients[0].displayName = 'Berglinse'
    const shown = async (ingredients: object[]) =>
      (await roundTrip(recipe, 'foodly', { tags: [], ingredients: ingredients as Ingredient[], me: 1 })).sections[0]
        .ingredients[0]

    expect(await shown([{ id: 7, name: 'Linse', aliases: ['berglinse'] }])).toMatchObject({
      ingredient: 7,
      displayName: 'berglinse',
    })
    expect((await shown([{ id: 7, name: 'Linse' }])).displayName).toBeNull()
    expect((await shown([{ id: 9, name: 'Hülsenfrucht', aliases: ['Linse'] }])).displayName).toBe('Linse')
    expect(await shown([{ id: 9, name: 'Hülsenfrucht', aliases: ['Berglinse'] }])).toMatchObject({
      ingredient: 9,
      text: 'rot',
      displayName: 'Berglinse',
    })
    expect(await shown([])).toMatchObject({ ingredient: null, text: 'Berglinse rot', displayName: null })
  })

  it('Foodly: an unknown ingredient becomes text, a token without its tag plain words', async () => {
    const recipe = fixture({ tags: [], notes: ['{Vegan} und {Pilz~lucide:leaf}'] })
    const body = await roundTrip(recipe, 'foodly', { tags: [], ingredients: [], me: 1 })
    expect(body.sections[0].ingredients[0]).toMatchObject({
      ingredient: null,
      text: 'Linse rot',
      amount: '500',
      unit: 'g',
    })
    expect(body.notes).toEqual(['Vegan und {Pilz~lucide:leaf}'])
  })

  it('Foodly: a file from before the note (#635) comes without one', async () => {
    expect((await roundTrip(fixture({ sizeNote: undefined }), 'foodly')).sizeNote).toBeNull()
  })

  it('Foodly: more portions than the editor takes stay', async () => {
    expect(await roundTrip(fixture({ sizeNumber: 1200 }), 'foodly')).toMatchObject({ sizeNumber: 1200 })
  })

  it('Foodly: less than a quarter portion, which the editor refuses, becomes a size in words', async () => {
    const body = await roundTrip(fixture({ sizeNumber: 0.1, sizeText: 'Blech', sizeNote: '1 Form' }), 'foodly')
    expect(body).toMatchObject({ sizeNumber: null, sizeText: '0.1 Blech · 1 Form' })
  })

  it('schema.org: the same up to the losses in docs/decisions/0010', async () => {
    const recipe = fixture()
    const body = await roundTrip(recipe, 'schema')
    const same = asCreated(recipe)
    expect(body).toEqual({
      ...same,
      name: 'Linsen Vegan',
      sizeText: 'Vegan Teller',
      sizeNote: null,
      sections: [
        {
          name: null,
          ingredients: [
            same.sections[0].ingredients[0],
            { ingredient: null, text: 'Vegan Brühe', amount: '1', amountPrefix: null, unit: 'l', displayName: null },
            { ingredient: null, text: 'Petersilie', amount: null, amountPrefix: null, unit: null, displayName: null },
          ],
          steps: ['Linsen Vegan waschen.', 'Kochen.'],
        },
        { name: 'Topping', ingredients: [], steps: ['Hacken und streuen.'] },
      ],
    })
  })

  it('schema.org: a source without an address, a plain portion count, new tags', async () => {
    const body = await roundTrip(
      fixture({ source: 'Omas Kochbuch', sizeNumber: 1.125, sizeText: null, tags: ['Schnell', 'VEGAN'] }),
      'schema',
    )
    expect(body).toMatchObject({
      source: 'Omas Kochbuch',
      sizeNumber: 1.13,
      sizeText: null,
      tags: ['Schnell', 'Vegan'],
    })
  })
})
