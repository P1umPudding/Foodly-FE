// A recipe brought in from outside (URL import #358, later the photo import #359) as the start of a new draft. The
// editor takes it from the router state of /recipes/new or from its own import dialog; nutrition rides beside the
// draft because the editor never edits it (it is saved once after Anlegen, see foodly.saveImportedNutrition).
import { newIngredient, newNote, newSection, newStep, type Draft } from './draft'
import { parseIngredientLine } from './ingredientLine'
import type { ImportedRecipe } from '../import/jsonLd'
import type { Ingredient, Nutrition, Tag } from '../api/protocol'

export type ImportedDraft = {
  draft: Partial<Omit<Draft, 'sections' | 'notes'>> & {
    sections?: { name: string; ingredients: string[]; steps: string[] }[]
    notes?: string[]
  }
  nutrition: Nutrition | null
}

const formatNumber = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 })

// Author, rating, image and unmatched keywords have no field of their own: one note the user can keep or delete.
function importNote(recipe: ImportedRecipe, unmatched: string[]): string | null {
  const parts = [
    recipe.author && `Autor: ${recipe.author}`,
    recipe.rating &&
      `Bewertung der Quelle: ${formatNumber(recipe.rating.value)}${recipe.rating.count === null ? '' : ` (${recipe.rating.count})`}`,
    recipe.imageUrl && `Bild: ${recipe.imageUrl}`,
    unmatched.length > 0 && `Weitere Stichworte: ${unmatched.join(', ')}`,
  ].filter((part): part is string => typeof part === 'string')
  return parts.length === 0 ? null : `Importiert. ${parts.join(' · ')}`
}

export function importedFromRecipe(
  recipe: ImportedRecipe,
  sourceUrl: string | null,
  tags: readonly Tag[],
): ImportedDraft {
  const byLowerId = new Map(tags.map((tag) => [tag.id.toLowerCase(), tag.id]))
  const matched: string[] = []
  const unmatched: string[] = []
  for (const word of recipe.keywords) {
    const id = byLowerId.get(word.toLowerCase())
    if (id === undefined) unmatched.push(word)
    else if (!matched.includes(id)) matched.push(id)
  }

  const steps = recipe.sections.length > 0 ? recipe.sections : [{ name: '', steps: [] }]
  const sections = steps.map((section, i) => ({
    name: section.name,
    ingredients: i === 0 ? recipe.ingredients : [],
    steps: section.steps,
  }))
  const note = importNote(recipe, unmatched)
  const portions = recipe.portions

  return {
    draft: {
      name: recipe.name,
      source: sourceUrl ?? recipe.url ?? '',
      workMinutes: recipe.prepMinutes,
      overallMinutes:
        recipe.totalMinutes ??
        (recipe.prepMinutes !== null && recipe.cookMinutes !== null ? recipe.prepMinutes + recipe.cookMinutes : null),
      ...(portions !== null
        ? { sizeMode: 'portions' as const, sizeNumber: portions, sizeText: '' }
        : recipe.yieldText !== null
          ? { sizeMode: 'text' as const, sizeNumber: null, sizeText: recipe.yieldText }
          : {}),
      tags: matched,
      notes: note === null ? [] : [note],
      sections,
    },
    // schema.org gives nutrition per serving; without a portion count Foodly would read it as the whole recipe.
    nutrition: portions === null ? null : recipe.nutrition,
  }
}

// Fresh row keys per application; ingredient lines go through the "Mehrere einfügen" parser against the catalog.
export function applyImported(
  base: Draft,
  { draft }: ImportedDraft,
  ingredients: readonly Pick<Ingredient, 'id' | 'name'>[],
): Draft {
  const { sections, notes, ...fields } = draft
  return {
    ...base,
    ...fields,
    notes: notes ? notes.map((text) => ({ ...newNote(), text })) : base.notes,
    sections: sections
      ? sections.map((section) => {
          const parsed = section.ingredients.map((line) => ({
            ...newIngredient(),
            ...parseIngredientLine(line, ingredients),
          }))
          return {
            ...newSection(),
            name: section.name,
            ingredients: parsed.length > 0 ? parsed : [newIngredient()],
            steps: section.steps.length > 0 ? section.steps.map((text) => ({ ...newStep(), text })) : [newStep()],
          }
        })
      : base.sections,
  }
}
