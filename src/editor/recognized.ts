// The photo review's fields (#359) as an editor draft: one section, ingredient lines through the same parser as
// „Mehrere einfügen“ (catalog hit or free text), one step per line.
import type { Ingredient } from '../api/protocol'
import { emptyDraft, newIngredient, newStep } from './draft'
import type { Draft } from './draft'
import { parseIngredientList } from './ingredientLine'

export type RecognizedFields = { name: string; ingredients: string; steps: string }

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')

export function draftFromFields(fields: RecognizedFields, catalog: readonly Pick<Ingredient, 'id' | 'name'>[]): Draft {
  const draft = emptyDraft()
  const ingredients = parseIngredientList(fields.ingredients, catalog).map((p) => ({ ...newIngredient(), ...p }))
  const steps = lines(fields.steps).map((text) => ({ ...newStep(), text }))
  const [section] = draft.sections
  return {
    ...draft,
    name: fields.name.trim(),
    // Empty lists keep the editor's one blank row, as in a new recipe.
    sections: [
      {
        ...section,
        ingredients: ingredients.length ? ingredients : section.ingredients,
        steps: steps.length ? steps : section.steps,
      },
    ],
  }
}
