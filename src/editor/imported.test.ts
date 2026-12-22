import { describe, expect, it } from 'vitest'
import { draftFromImported, importedFromRecipe, readImported, sendableNutrition } from './imported'
import type { ImportedRecipe } from '../import/jsonLd'
import type { Tag } from '../api/protocol'

const recipe: ImportedRecipe = {
  name: 'Spaghetti Carbonara',
  url: 'https://www.example.org/rezepte/carbonara',
  yieldText: '4 Portionen',
  portionsText: null,
  imagePaths: [],
  description: [],
  credit: null,
  portions: 4,
  prepMinutes: 15,
  cookMinutes: 10,
  totalMinutes: null,
  ingredients: ['400 g Spaghetti', '3 Eier'],
  sections: [{ name: '', steps: ['Kochen.', 'Vermengen.'] }],
  imageUrl: 'https://img.example.org/c.jpg',
  author: 'Kochfan42',
  keywords: ['hauptgericht', 'Nudeln', 'Schnell'],
  rating: { value: 4.6, count: 1234 },
  nutrition: { kcal: 650, fat: 28, carbs: 70, protein: 27 },
}

const tags = ['Hauptgericht', 'Schnell', 'Vegan'].map((id) => ({ id, svg: null })) as Tag[]

describe('importedFromRecipe', () => {
  it('maps the fields, matches known tags case-insensitively and notes the rest', () => {
    const { draft, nutrition, info } = importedFromRecipe(recipe, 'https://eingegeben.example/x', {
      tags,
      ingredients: [],
    })
    expect(draft).toMatchObject({
      name: 'Spaghetti Carbonara',
      source: 'https://eingegeben.example/x',
      workMinutes: 15,
      overallMinutes: 25,
      sizeMode: 'portions',
      sizeNumber: 4,
      tags: ['Hauptgericht', 'Schnell'],
    })
    expect(draft.notes?.map((n) => n.text)).toEqual([
      'Importiert. Autor: Kochfan42 · Bewertung der Quelle: 4,6 (1234) · Bild: https://img.example.org/c.jpg · Weitere Stichworte: Nudeln',
    ])
    expect(nutrition).toEqual(recipe.nutrition)
    expect(info).toEqual({ kind: 'url', source: 'https://eingegeben.example/x' })
  })

  it("falls back to the page's own url and to a size text", () => {
    const imported = importedFromRecipe({ ...recipe, portions: null, yieldText: '1 Kastenform' }, null, {
      tags,
      ingredients: [],
    })
    expect(imported.draft).toMatchObject({
      source: recipe.url,
      sizeMode: 'text',
      sizeNumber: null,
      sizeText: '1 Kastenform',
    })
    // Per-serving values would read as the whole recipe without a portion count.
    expect(imported.nutrition).toBeNull()
  })
})

describe('draftFromImported with a URL import', () => {
  it('fills an empty draft with parsed ingredient rows and steps', () => {
    const draft = draftFromImported(importedFromRecipe(recipe, null, { tags, ingredients: [{ id: 9, name: 'Eier' }] }))
    expect(draft.name).toBe('Spaghetti Carbonara')
    expect(draft.sections).toHaveLength(1)
    expect(
      draft.sections[0].ingredients.map(({ ingredient, text, amount, unit }) => ({ ingredient, text, amount, unit })),
    ).toEqual([
      { ingredient: null, text: 'Spaghetti', amount: '400', unit: 'g' },
      { ingredient: 9, text: '', amount: '3', unit: '' },
    ])
    expect(draft.sections[0].steps.map((s) => s.text)).toEqual(['Kochen.', 'Vermengen.'])
    expect(new Set([...draft.sections[0].ingredients, ...draft.sections[0].steps].map((r) => r.key)).size).toBe(4)
  })

  it('keeps one empty row where the source has none', () => {
    const draft = draftFromImported(
      importedFromRecipe({ ...recipe, ingredients: [], sections: [] }, null, { tags: [], ingredients: [] }),
    )
    expect(draft.sections[0].ingredients).toHaveLength(1)
    expect(draft.sections[0].steps).toHaveLength(1)
  })

  it('survives the router state round trip (structured clone) as a valid import', () => {
    const imported = importedFromRecipe(recipe, null, { tags, ingredients: [] })
    const { imageUrl, ...rest } = imported
    expect(imageUrl).toBe('https://img.example.org/c.jpg')
    // The image is fetched only on the direct hand-over: a reload must not upload it again.
    expect(readImported(structuredClone({ imported }))).toEqual(rest)
  })

  it('keeps the id of a handed-over photo, and only a string one (#400)', () => {
    const base = { draft: { name: 'X' }, info: { kind: 'photo' } }
    expect(readImported({ imported: { ...base, photoId: 'photo-1' } })?.photoId).toBe('photo-1')
    expect(readImported({ imported: { ...base, photoId: 42 } })).not.toHaveProperty('photoId')
  })

  it('hands over no image when the source has none', () => {
    expect(importedFromRecipe({ ...recipe, imageUrl: null }, null, { tags, ingredients: [] })).not.toHaveProperty(
      'imageUrl',
    )
  })
})

describe('sendableNutrition', () => {
  it('accepts finite values >= 0, with or without the optional ones', () => {
    expect(sendableNutrition({ kcal: 100, fat: 0, carbs: 1.5, protein: 2 })).toBe(true)
    expect(sendableNutrition({ kcal: 100, fat: 0, carbs: 1.5, protein: 2, salt: 0.4 })).toBe(true)
  })

  it('refuses what the server would reject', () => {
    expect(sendableNutrition(null)).toBe(false)
    expect(sendableNutrition({ kcal: NaN, fat: 0, carbs: 0, protein: 0 })).toBe(false)
    expect(sendableNutrition({ kcal: -1, fat: 0, carbs: 0, protein: 0 })).toBe(false)
    expect(sendableNutrition({ kcal: 1, fat: 0, carbs: 0, protein: 0, sugar: Infinity })).toBe(false)
    expect(sendableNutrition({ kcal: 1, fat: 0, carbs: 0, protein: 0, saturatedFat: -1 })).toBe(false)
    expect(sendableNutrition({ kcal: 1, fat: 1, carbs: 0, protein: 0, saturatedFat: 0.5 })).toBe(true)
  })
})
