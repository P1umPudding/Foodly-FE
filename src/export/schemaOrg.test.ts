import { describe, expect, it } from 'vitest'
import { extractRecipe } from '../import/jsonLd'
import { isoDuration, toSchemaRecipe } from './schemaOrg'
import { catalog, recipe } from './testRecipes'

const path = (image: { hash: string }) => `images/${image.hash}.jpg`

describe('toSchemaRecipe', () => {
  it('maps every field', () => {
    expect(toSchemaRecipe(recipe(), catalog, path)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: 'Linsen Vegan',
      description: 'Schmeckt aufgewärmt.\n\nMit Brot.',
      image: ['images/hash1.jpg', 'images/hash2.jpg'],
      keywords: 'Vegan, Suppe',
      url: 'https://example.org/linsen',
      prepTime: 'PT20M',
      totalTime: 'PT1H30M',
      recipeYield: ['4', '4 Vegan Teller'],
      recipeIngredient: ['ca. 500 g Linse rot', '1 l Vegan Brühe', 'Petersilie'],
      recipeInstructions: [
        { '@type': 'HowToStep', text: 'Linsen Vegan waschen.' },
        { '@type': 'HowToStep', text: 'Kochen.' },
        {
          '@type': 'HowToSection',
          name: 'Topping',
          itemListElement: [{ '@type': 'HowToStep', text: 'Hacken und streuen.' }],
        },
      ],
      nutrition: {
        '@type': 'NutritionInformation',
        calories: '1250 kcal',
        fatContent: '12.5 g',
        carbohydrateContent: '40.13 g',
        proteinContent: '21 g',
        sodiumContent: '480 mg',
        saltContent: '1.2 g',
      },
      dateCreated: '2026-05-14T18:20:00Z',
      dateModified: '2026-06-01T09:00:00Z',
    })
  })

  it('leaves out what the recipe does not have', () => {
    const bare = recipe({
      name: 'Tee',
      tags: [],
      source: null,
      workMinutes: null,
      overallMinutes: null,
      sizeNumber: null,
      sizeText: null,
      notes: [],
      sections: [],
      nutrition: null,
      createdAt: null,
      updatedAt: null,
    })
    expect(toSchemaRecipe(bare, catalog, () => null)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: 'Tee',
    })
  })

  it('names a source that is no address, and skips nutrition without a portion count', () => {
    const r = toSchemaRecipe(recipe({ source: 'Omas Rezept', sizeNumber: null, sizeText: '28 cm Form' }), catalog, path)
    expect(r).toMatchObject({ creditText: 'Omas Rezept', recipeYield: '28 cm Form' })
    expect(r).not.toHaveProperty('url')
    expect(r).not.toHaveProperty('nutrition')
  })

  it('is read back by our own parser', () => {
    const read = extractRecipe(JSON.stringify([toSchemaRecipe(recipe(), catalog, path)]))
    expect(read).toMatchObject({
      name: 'Linsen Vegan',
      url: 'https://example.org/linsen',
      portions: 4,
      yieldText: '4 Vegan Teller',
      prepMinutes: 20,
      totalMinutes: 90,
      ingredients: ['ca. 500 g Linse rot', '1 l Vegan Brühe', 'Petersilie'],
      sections: [
        { name: '', steps: ['Linsen Vegan waschen.', 'Kochen.'] },
        { name: 'Topping', steps: ['Hacken und streuen.'] },
      ],
      keywords: ['Vegan', 'Suppe'],
      nutrition: { kcal: 1250, fat: 12.5, carbs: 40.13, protein: 21, salt: 1.2 },
    })
  })
})

it.each([
  [null, undefined],
  [0, undefined],
  [45, 'PT45M'],
  [60, 'PT1H'],
  [1530, 'PT25H30M'],
])('isoDuration(%s) is %s', (minutes, iso) => {
  expect(isoDuration(minutes)).toBe(iso)
})
