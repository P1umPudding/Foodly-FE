import { describe, expect, it } from 'vitest'
import { extractRecipe, isoMinutes, NoRecipeError } from './jsonLd'
import chefkoch from './fixtures/chefkoch.html?raw'
import eatsmarter from './fixtures/eatsmarter.json?raw'
import graph from './fixtures/graph.json?raw'
import none from './fixtures/none.html?raw'

describe('isoMinutes', () => {
  it.each([
    ['PT15M', 15],
    ['PT1H30M', 90],
    ['P0DT0H20M', 20],
    ['PT90M', 90],
    ['P1D', 1440],
    ['PT30S', 1],
  ])('%s → %i', (value, minutes) => expect(isoMinutes(value)).toBe(minutes))

  it.each(['', 'P', 'PT', '15 Minuten', 'PT0M', null, 15])('%s → null', (value) => expect(isoMinutes(value)).toBeNull())
})

describe('extractRecipe', () => {
  it('reads a Chefkoch-like page: JSON-LD in HTML next to other blocks, instructions as one string', () => {
    expect(extractRecipe(chefkoch)).toEqual({
      name: 'Spaghetti Carbonara',
      url: 'https://www.example.org/rezepte/carbonara',
      yieldText: '4 Portionen',
      portions: 4,
      prepMinutes: 15,
      cookMinutes: 10,
      totalMinutes: 25,
      ingredients: ['400 g Spaghetti', '150 g Speck', '3 Eier', 'Salz & Pfeffer'],
      sections: [
        {
          name: '',
          steps: ['Spaghetti in Salzwasser kochen.', 'Speck anbraten.', 'Alles mit den Eiern vermengen.'],
        },
      ],
      imageUrl: 'https://img.example.org/carbonara.jpg',
      imagePaths: [],
      portionsText: null,
      description: [],
      credit: null,
      author: 'Kochfan42',
      keywords: ['Hauptgericht', 'Italienisch', 'Nudeln', 'Schnell', 'Ei'],
      rating: { value: 4.6, count: 1234 },
      nutrition: { kcal: 650, fat: 28, carbs: 70.5, protein: 27 },
    })
  })

  it('reads an EatSmarter-like block: @type array, HowToSteps, image objects, salt from sodium', () => {
    const recipe = extractRecipe(eatsmarter)
    expect(recipe.name).toBe('Linsensuppe mit Möhren')
    expect(recipe.portions).toBe(2)
    expect(recipe.yieldText).toBe('2 Portionen')
    expect([recipe.prepMinutes, recipe.cookMinutes, recipe.totalMinutes]).toEqual([20, 60, null])
    expect(recipe.sections).toEqual([
      { name: '', steps: ['Möhren schälen und würfeln.', 'Mit Linsen und Brühe 30 Minuten kochen.'] },
    ])
    expect(recipe.imageUrl).toBe('https://img.example.net/linsen.jpg')
    expect(recipe.author).toBe('Beispielredaktion')
    expect(recipe.keywords).toEqual(['Suppe', 'Deutsch', 'vegan', 'Eintopf'])
    expect(recipe.rating).toEqual({ value: 4, count: 12 })
    expect(recipe.nutrition).toEqual({ kcal: 380, fat: 4, carbs: 55, protein: 22, sugar: 6, fiber: 12, salt: 2 })
  })

  it('takes saturatedFatContent like sugarContent (#619)', () => {
    const page = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe',
      name: 'Butterkuchen',
      nutrition: {
        calories: '420 kcal',
        fatContent: '20 g',
        saturatedFatContent: '5 g',
        carbohydrateContent: '50 g',
        proteinContent: '6 g',
      },
    })}</script>`
    expect(extractRecipe(page).nutrition).toEqual({ kcal: 420, fat: 20, saturatedFat: 5, carbs: 50, protein: 6 })
  })

  it('finds the Recipe in @graph and keeps HowToSections as sections', () => {
    const recipe = extractRecipe(graph)
    expect(recipe.name).toBe('Marmorkuchen')
    expect(recipe.portions).toBeNull()
    expect(recipe.yieldText).toBe('1 Kastenform')
    expect(recipe.totalMinutes).toBe(75)
    expect(recipe.sections).toEqual([
      { name: 'Teig', steps: ['Butter und Zucker schaumig rühren.', 'Eier einzeln unterrühren.'] },
      { name: 'Backen', steps: ['Bei 175 °C 50 Minuten backen.'] },
    ])
    expect(recipe.nutrition).toBeNull()
    expect(recipe.rating).toBeNull()
  })

  it('reads thousands separators as such, decimals as decimals', () => {
    const recipe = extractRecipe(
      JSON.stringify({
        '@type': 'Recipe',
        name: 'X',
        nutrition: {
          calories: '1.200 kcal',
          fatContent: '12,5 g',
          carbohydrateContent: '0,5 g',
          proteinContent: '1,250 g',
        },
      }),
    )
    expect(recipe.nutrition).toEqual({ kcal: 1200, fat: 12.5, carbs: 0.5, protein: 1250 })
  })

  it('drops nutrition whose numbers mix separators instead of reading NaN', () => {
    const recipe = extractRecipe(
      JSON.stringify({
        '@type': 'Recipe',
        name: 'X',
        nutrition: { calories: '1.250,5 kcal', fatContent: '1 g', carbohydrateContent: '2 g', proteinContent: '3 g' },
      }),
    )
    expect(recipe.nutrition).toBeNull()
  })

  it('takes JSON numbers as they are, never as thousands', () => {
    const recipe = extractRecipe(
      JSON.stringify({
        '@type': 'Recipe',
        name: 'X',
        aggregateRating: { ratingValue: 4.667, ratingCount: 1234 },
        nutrition: { calories: 1200, fatContent: 1.125, carbohydrateContent: 0.5, proteinContent: 12 },
      }),
    )
    expect(recipe.rating).toEqual({ value: 4.667, count: 1234 })
    expect(recipe.nutrition).toEqual({ kcal: 1200, fat: 1.125, carbs: 0.5, protein: 12 })
  })

  it.each([
    ['4.667', '1.234', { value: 4.667, count: 1234 }],
    ['4,5', '12', { value: 4.5, count: 12 }],
    [-1, 3, null],
  ])('reads ratingValue %j as a decimal (count %j)', (ratingValue, ratingCount, rating) => {
    const recipe = extractRecipe(
      JSON.stringify({ '@type': 'Recipe', name: 'X', aggregateRating: { ratingValue, ratingCount } }),
    )
    expect(recipe.rating).toEqual(rating)
  })

  it('keeps loose steps and sections in source order', () => {
    const recipe = extractRecipe(
      JSON.stringify({
        '@type': 'Recipe',
        name: 'X',
        recipeInstructions: [
          { '@type': 'HowToSection', name: 'Teig', itemListElement: [{ '@type': 'HowToStep', text: 'Rühren.' }] },
          { '@type': 'HowToStep', text: 'Ruhen lassen.' },
          { '@type': 'HowToSection', name: 'Backen', itemListElement: [{ '@type': 'HowToStep', text: 'Backen.' }] },
        ],
      }),
    )
    expect(recipe.sections).toEqual([
      { name: 'Teig', steps: ['Rühren.'] },
      { name: '', steps: ['Ruhen lassen.'] },
      { name: 'Backen', steps: ['Backen.'] },
    ])
  })

  it('skips nutrition without the four required values', () => {
    const recipe = extractRecipe(
      JSON.stringify({ '@type': 'Recipe', name: 'X', nutrition: { calories: '100 kcal', fatContent: '1 g' } }),
    )
    expect(recipe.nutrition).toBeNull()
  })

  it.each([
    ['a page without a Recipe block (and a broken one)', none],
    ['plain text', 'Spaghetti kochen'],
    ['broken JSON', '{ "@type": "Recipe", '],
    ['a Recipe without a name', JSON.stringify({ '@type': 'Recipe', recipeIngredient: ['1 Ei'] })],
  ])('throws NoRecipeError for %s', (_, source) => {
    expect(() => extractRecipe(source)).toThrow(NoRecipeError)
    expect(() => extractRecipe(source)).toThrow('Kein Rezept gefunden.')
  })

  // #394: the recipe image comes in three shapes; the first usable http(s) address wins.
  it.each([
    ['a plain string', 'https://img.example.org/a.jpg'],
    [
      'an array of strings, junk first',
      ['', 'data:image/png;base64,xx', 'https://img.example.org/a.jpg', 'https://x/b.jpg'],
    ],
    ['a single ImageObject', { '@type': 'ImageObject', url: 'https://img.example.org/a.jpg', width: 800 }],
    [
      'ImageObjects, a non-http one first',
      [
        { '@type': 'ImageObject', url: 'ftp://img.example.org/x.jpg' },
        { '@type': 'ImageObject', url: 'https://img.example.org/a.jpg' },
      ],
    ],
  ])('takes the image from %s', (_, image) => {
    const recipe = extractRecipe(JSON.stringify({ '@type': 'Recipe', name: 'X', image }))
    expect(recipe.imageUrl).toBe('https://img.example.org/a.jpg')
  })

  it('never takes a non-http image or url', () => {
    const recipe = extractRecipe(
      JSON.stringify({ '@type': 'Recipe', name: 'X', image: 'javascript:alert(1)', url: 'data:text/html,x' }),
    )
    expect(recipe.imageUrl).toBeNull()
    expect(recipe.url).toBeNull()
  })
})
