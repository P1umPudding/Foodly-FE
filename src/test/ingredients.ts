import type { Ingredient } from '../api/protocol'

// A catalog entry with every optional field unknown; tests set only what they check.
export function ingredient(id: number, name: string, extra: Partial<Ingredient> = {}): Ingredient {
  return {
    id,
    name,
    plural: null,
    weightPlural: null,
    category: 'sonstiges',
    aliases: [],
    densityGPerMl: null,
    pieceWeightG: null,
    unitWeights: [],
    nutritionPer100g: null,
    nutritionSource: null,
    ...extra,
  }
}
