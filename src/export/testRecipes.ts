// Test fixtures of the export (#646).
import type { ImageRef, Recipe } from '../api/protocol'

export const image = (id: number): ImageRef => ({ id, hash: `hash${id}`, name: `Bild ${id}` })

export function recipe(over: Partial<Recipe> = {}): Recipe {
  return {
    id: 5,
    owner: 1,
    editors: [21],
    viewers: [22],
    createdAt: '2026-05-14T18:20:00Z',
    updatedAt: '2026-06-01T09:00:00Z',
    myAccessSince: '2026-05-14T18:20:00Z',
    name: 'Linsen {Vegan}',
    tags: ['Vegan', 'Suppe~fluent:1f372'],
    source: 'https://example.org/linsen',
    rating: [
      { user: 1, rating: 4 },
      { user: 23, rating: 2 },
    ],
    time: 'über Nacht',
    workMinutes: 20,
    overallMinutes: 90,
    sizeNumber: 4,
    sizeText: '{Vegan} Teller',
    sizeNote: '1 Topf {Vegan}',
    notes: ['Schmeckt aufgewärmt.', 'Mit Brot.'],
    mainImage: image(1),
    images: [image(2)],
    sections: [
      {
        id: 1,
        name: null,
        ingredients: [
          {
            id: 1,
            ingredient: { id: 7, name: 'Linse' },
            text: 'rot',
            amount: '500',
            amountPrefix: 'ca.',
            displayName: null,
            unit: 'g',
          },
          {
            id: 2,
            ingredient: null,
            text: '{Vegan} Brühe',
            amount: '1',
            amountPrefix: null,
            displayName: null,
            unit: 'l',
          },
        ],
        steps: ['Linsen {Vegan} waschen.', 'Kochen.'],
      },
      {
        id: 2,
        name: 'Topping',
        ingredients: [
          {
            id: 3,
            ingredient: null,
            text: 'Petersilie',
            amount: null,
            amountPrefix: null,
            displayName: null,
            unit: null,
          },
        ],
        steps: ['Hacken und streuen.'],
      },
    ],
    nutrition: { kcal: 1250, fat: 12.5, carbs: 40.125, protein: 21, salt: 1.2 },
    ...over,
  }
}

export const catalog = { tags: { Vegan: { id: 'Vegan', svg: null } }, ingredients: {} }
