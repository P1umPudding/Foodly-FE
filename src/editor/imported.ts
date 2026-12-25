// A new recipe started from something outside the editor: the photo review (#359) or the URL import (#358). It
// reaches /recipes/new as router state `{ imported }` and the editor reads it once as its starting draft (the URL
// dialog hands it over directly); nothing is saved before „Anlegen“.
import { SERVINGS_LIMITS } from '../cook/size'
import type { ImportedRecipe } from '../import/jsonLd'
import type { CreateRecipe, Ingredient, Nutrition, Tag } from '../api/protocol'
import { emptyDraft, newIngredient, newNote, newSection, newStep, nextKey } from './draft'
import type { Draft } from './draft'
import { parseIngredientLine } from './ingredientLine'

export type ImportInfo = { kind: 'photo' | 'url' | 'file'; source?: string }

// An image that waits in its file until it is uploaded, so big photos don't fill the memory. null: it isn't there.
export type ImageReader = () => Promise<Blob | null>

export type ImportedDraft = {
  // Only what the import found; the rest comes from an empty draft.
  draft: Partial<Draft>
  // URL and file imports may bring it, per portion when the draft has a portion count, else for the whole recipe; the
  // editor has no field for it and sends it once with Anlegen (in the create body).
  nutrition?: Nutrition | null
  info: ImportInfo
  // The source's recipe image (#394): the editor downloads and uploads it after the dialog closed. Only on the direct
  // hand-over from the URL dialog; readImported drops it, so a reload never fetches or uploads it again.
  imageUrl?: string
  // „Foto als Rezeptbild verwenden“ (#400): the photo waits in photoHandoff, uploaded at Anlegen. After a reload the id
  // finds nothing, and the recipe goes without.
  photoId?: string
  // A file's images (#647), uploaded at Anlegen. Like imageUrl only on the direct hand-over from the dialog.
  photos?: ImageReader[]
  // The user's own rating from a Foodly export (#831), set once the recipe exists. Also only on the direct hand-over.
  rating?: number
}

export const importedState = (imported: ImportedDraft) => ({ imported })

// What the backend accepts: every value a finite number >= 0. Anything else would fail the whole create (422).
export function sendableNutrition(nutrition: Nutrition | null | undefined): nutrition is Nutrition {
  if (!nutrition) return false
  const values = [nutrition.kcal, nutrition.fat, nutrition.carbs, nutrition.protein]
  for (const key of ['saturatedFat', 'sugar', 'fiber', 'salt'] as const)
    if (nutrition[key] !== undefined) values.push(nutrition[key])
  return values.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
}

// For the create body, while the values keep their meaning: per portion with a count, else the whole recipe (like
// „Kopie erstellen“). Values the server would reject are left out rather than blocking the create.
export function importedNutrition(
  { draft, nutrition }: Pick<ImportedDraft, 'draft' | 'nutrition'>,
  body: Pick<CreateRecipe, 'sizeNumber'>,
): Nutrition | undefined {
  const sameBasis = (body.sizeNumber !== null) === ((draft.sizeNumber ?? null) !== null)
  return sameBasis && sendableNutrition(nutrition) ? nutrition : undefined
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const wellFormedSection = (s: unknown) => isObject(s) && Array.isArray(s.ingredients) && Array.isArray(s.steps)

// History state survives a reload, the key counter doesn't, so every row gets a fresh key. Anything not shaped like
// an import is ignored (null): an old or foreign state must not crash the editor.
export function readImported(state: unknown): ImportedDraft | null {
  const imported = isObject(state) ? state.imported : undefined
  if (!isObject(imported) || !isObject(imported.draft) || !isObject(imported.info)) return null
  const { draft } = imported
  if (draft.name !== undefined && typeof draft.name !== 'string') return null
  if (draft.notes !== undefined && !Array.isArray(draft.notes)) return null
  if (draft.sections !== undefined && !(Array.isArray(draft.sections) && draft.sections.every(wellFormedSection)))
    return null
  const { imageUrl: _ignored, photos: _dropped, rating: _unrated, photoId, ...rest } = imported
  return (typeof photoId === 'string' ? { ...rest, photoId } : rest) as unknown as ImportedDraft
}

export function draftFromImported(imported: ImportedDraft): Draft {
  const base = emptyDraft()
  const { notes, sections, ...rest } = imported.draft
  return {
    ...base,
    ...rest,
    notes: notes?.map((n) => ({ ...n, key: nextKey() })) ?? base.notes,
    sections:
      sections && sections.length > 0
        ? sections.map((section) => ({
            ...section,
            key: nextKey(),
            ingredients: section.ingredients.map((i) => ({ ...i, key: nextKey() })),
            steps: section.steps.map((st) => ({ ...st, key: nextKey() })),
          }))
        : base.sections,
  }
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

// URL import (#358): a parsed schema.org/Recipe as an import. Keywords match existing tags case-insensitively (no new
// tags); ingredient lines go through the "Mehrere einfügen" parser against the catalog.
export function importedFromRecipe(
  recipe: ImportedRecipe,
  sourceUrl: string | null,
  catalog: { tags: readonly Tag[]; ingredients: readonly Pick<Ingredient, 'id' | 'name'>[] },
): ImportedDraft {
  const byLowerId = new Map(catalog.tags.map((tag) => [tag.id.toLowerCase(), tag.id]))
  const matched: string[] = []
  const unmatched: string[] = []
  for (const word of recipe.keywords) {
    const id = byLowerId.get(word.toLowerCase())
    if (id === undefined) unmatched.push(word)
    else if (!matched.includes(id)) matched.push(id)
  }

  const steps = recipe.sections.length > 0 ? recipe.sections : [{ name: '', steps: [] }]
  const sections = steps.map((section, i) => {
    const lines = i === 0 ? recipe.ingredients : []
    return {
      ...newSection(),
      name: section.name,
      ingredients:
        lines.length > 0
          ? lines.map((line) => ({ ...newIngredient(), ...parseIngredientLine(line, catalog.ingredients) }))
          : [newIngredient()],
      steps: section.steps.length > 0 ? section.steps.map((text) => ({ ...newStep(), text })) : [newStep()],
    }
  })
  const note = importNote(recipe, unmatched)
  const portions = recipe.portions
  const source = sourceUrl ?? recipe.url ?? ''

  return {
    draft: {
      name: recipe.name,
      source,
      workMinutes: recipe.prepMinutes,
      overallMinutes:
        recipe.totalMinutes ??
        (recipe.prepMinutes !== null && recipe.cookMinutes !== null ? recipe.prepMinutes + recipe.cookMinutes : null),
      ...(portions !== null
        ? {
            sizeMode: 'portions' as const,
            sizeNumber: portions,
            sizeText: '',
            ...(portions > SERVINGS_LIMITS.max && { sizeMax: portions }),
          }
        : recipe.yieldText !== null
          ? { sizeMode: 'text' as const, sizeNumber: null, sizeText: recipe.yieldText }
          : {}),
      tags: matched,
      notes: note === null ? [] : [{ ...newNote(), text: note }],
      sections,
    },
    // schema.org gives nutrition per serving; without a portion count Foodly would read it as the whole recipe.
    nutrition: portions === null ? null : recipe.nutrition,
    info: { kind: 'url', ...(source === '' ? {} : { source }) },
    ...(recipe.imageUrl === null ? {} : { imageUrl: recipe.imageUrl }),
  }
}
