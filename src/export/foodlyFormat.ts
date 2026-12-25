// The „Foodly (vollständig)“ export file (#646): its shape, how a recipe gets into it, and the type guard the import
// (#647) checks a parsed file with. Format and rules: docs/decisions/0010-recipe-file-format.md.
import type { ImageRef, Nutrition, Recipe, RecipeIngredient, Section, UserId } from '../api/protocol'

export const FOODLY_FORMAT = 'foodly-export'
export const FOODLY_VERSION = 1
export const FOODLY_FILE = 'foodly-export.json'

// The wire recipe without whose it is and who has access.
export type ExportedRecipe = Omit<
  Recipe,
  | 'owner'
  | 'editors'
  | 'viewers'
  | 'editorGroups'
  | 'viewerGroups'
  | 'myRole'
  | 'categoryShare'
  | 'myAccessSince'
  | 'syncVersion'
>
export type FoodlyExport = {
  format: typeof FOODLY_FORMAT
  version: typeof FOODLY_VERSION
  exportedAt: string
  recipes: ExportedRecipe[]
}

// A fixed list of fields, not „everything but owner“: whatever the backend adds later stays out of the file until
// someone decides about it.
export function toExportedRecipe(recipe: Recipe, userId: UserId | null): ExportedRecipe {
  return {
    id: recipe.id,
    createdAt: recipe.createdAt,
    updatedAt: recipe.updatedAt,
    name: recipe.name,
    tags: recipe.tags,
    source: recipe.source,
    rating: recipe.rating.filter((r) => r.user === userId).map(({ user, rating }) => ({ user, rating })),
    workMinutes: recipe.workMinutes,
    overallMinutes: recipe.overallMinutes,
    sizeNumber: recipe.sizeNumber,
    sizeText: recipe.sizeText,
    sizeNote: recipe.sizeNote ?? null,
    notes: recipe.notes,
    mainImage: recipe.mainImage && exportedImage(recipe.mainImage),
    images: recipe.images.map(exportedImage),
    sections: recipe.sections.map((s) => ({
      id: s.id,
      name: s.name,
      ingredients: s.ingredients.map((i) => ({
        id: i.id,
        ingredient: i.ingredient && { id: i.ingredient.id, name: i.ingredient.name },
        text: i.text,
        amount: i.amount,
        amountPrefix: i.amountPrefix,
        unit: i.unit,
        displayName: i.displayName ?? null,
      })),
      steps: s.steps,
    })),
    nutrition: recipe.nutrition ?? null,
  }
}

const exportedImage = ({ id, hash, name }: ImageRef): ImageRef => ({ id, hash, name })

// `time`, the free text recipes had before #971, is still written as null: older apps reject a file without it. Reading
// ignores it.
export function foodlyExport(recipes: ExportedRecipe[], now: Date): FoodlyExport {
  return {
    format: FOODLY_FORMAT,
    version: FOODLY_VERSION,
    exportedAt: now.toISOString(),
    recipes: recipes.map((r) => ({ ...r, time: null })),
  }
}

type Check = (value: unknown) => boolean

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isString: Check = (v) => typeof v === 'string'
const isNumber: Check = (v) => typeof v === 'number' && Number.isFinite(v)
const orNull =
  (check: Check): Check =>
  (v) =>
    v === null || check(v)
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v)
const listOf =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(check)
// Typed by the protocol type, so a field added there without a check here fails the build.
const shape =
  <T>(fields: Record<keyof T, Check>): Check =>
  (v) =>
    isObject(v) && Object.entries<Check>(fields).every(([key, check]) => check(v[key]))

const isImage = shape<ImageRef>({ id: isNumber, hash: isString, name: orNull(isString) })
const isIngredient = shape<RecipeIngredient>({
  id: isNumber,
  ingredient: orNull(shape<{ id: number; name: string }>({ id: isNumber, name: isString })),
  text: orNull(isString),
  amount: orNull(isString),
  amountPrefix: orNull(isString),
  unit: orNull(isString),
  displayName: optional(orNull(isString)),
})
const isSection = shape<Section>({
  id: isNumber,
  name: orNull(isString),
  ingredients: listOf(isIngredient),
  steps: listOf(isString),
})
const isNutrition = shape<Required<Nutrition>>({
  kcal: isNumber,
  fat: isNumber,
  carbs: isNumber,
  protein: isNumber,
  saturatedFat: optional(isNumber),
  sugar: optional(isNumber),
  fiber: optional(isNumber),
  salt: optional(isNumber),
})
const isRecipe = shape<Required<ExportedRecipe>>({
  id: isNumber,
  createdAt: orNull(isString),
  updatedAt: orNull(isString),
  name: isString,
  tags: listOf(isString),
  source: orNull(isString),
  rating: listOf(shape<{ user: number; rating: number }>({ user: isNumber, rating: isNumber })),
  workMinutes: orNull(isNumber),
  overallMinutes: orNull(isNumber),
  sizeNumber: orNull(isNumber),
  sizeText: orNull(isString),
  sizeNote: optional(orNull(isString)),
  notes: listOf(isString),
  mainImage: orNull(isImage),
  images: listOf(isImage),
  sections: listOf(isSection),
  nutrition: optional(orNull(isNutrition)),
})

export function isFoodlyExport(value: unknown): value is FoodlyExport {
  return (
    isObject(value) &&
    value.format === FOODLY_FORMAT &&
    value.version === FOODLY_VERSION &&
    isString(value.exportedAt) &&
    listOf(isRecipe)(value.recipes)
  )
}
