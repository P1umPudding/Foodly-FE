// A recipe as schema.org/Recipe (JSON-LD) for other apps (#646). The field table is in
// docs/decisions/0010-recipe-file-format.md; src/import/jsonLd.ts reads the result back.
import type { ImageRef, Ingredient, IngredientId, Recipe, Tag } from '../api/protocol'
import { parseTagId } from '../api/tags'
import { formatIngredient } from '../api/views'
import { plainTagText } from '../lib/tagTokens'

export type Catalog = { tags: Record<string, Tag>; ingredients: Record<IngredientId, Ingredient> }

export type SchemaRecipe = { '@context': 'https://schema.org'; '@type': 'Recipe'; name: string } & Record<
  string,
  unknown
>

// `imagePath` gives the image's path within the ZIP, null for one that isn't in it.
export function toSchemaRecipe(
  recipe: Recipe,
  catalog: Catalog,
  imagePath: (image: ImageRef) => string | null,
): SchemaRecipe {
  const plain = (text: string | null) =>
    plainTagText(text ?? '', catalog.tags)
      .replace(/\s+/g, ' ')
      .trim()
  const source = recipe.source?.trim() ?? ''
  const isUrl = /^https?:\/\/\S+$/i.test(source)
  const images = (recipe.mainImage ? [recipe.mainImage, ...recipe.images] : recipe.images)
    .map(imagePath)
    .filter((path) => path !== null)

  return withoutEmpty({
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: plain(recipe.name),
    description: recipe.notes
      .map(plain)
      .filter((note) => note !== '')
      .join('\n\n'),
    image: [...new Set(images)],
    keywords: recipe.tags.map((id) => parseTagId(id).name).join(', '),
    url: isUrl ? source : undefined,
    creditText: isUrl ? undefined : plain(source),
    prepTime: isoDuration(recipe.workMinutes),
    totalTime: isoDuration(recipe.overallMinutes),
    recipeYield: recipeYield(recipe.sizeNumber, plain(recipe.sizeText)),
    recipeIngredient: recipe.sections
      .flatMap((s) => s.ingredients)
      .map((line) =>
        plain(formatIngredient(line, line.ingredient ? catalog.ingredients[line.ingredient.id] : undefined)),
      )
      .filter((line) => line !== ''),
    recipeInstructions: recipe.sections.flatMap((section): object[] => {
      const steps = section.steps
        .map(plain)
        .filter((text) => text !== '')
        .map((text) => ({ '@type': 'HowToStep', text }))
      const name = plain(section.name)
      return name === '' || steps.length === 0 ? steps : [{ '@type': 'HowToSection', name, itemListElement: steps }]
    }),
    dateCreated: recipe.createdAt,
    dateModified: recipe.updatedAt,
  })
}

function withoutEmpty(recipe: SchemaRecipe): SchemaRecipe {
  const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)
  return Object.fromEntries(Object.entries(recipe).filter(([, value]) => !isEmpty(value))) as SchemaRecipe
}

export function isoDuration(minutes: number | null): string | undefined {
  if (minutes === null || minutes <= 0) return undefined
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `PT${h > 0 ? `${h}H` : ''}${m > 0 ? `${m}M` : ''}`
}

// The bare count next to the text: recipe apps take the number for scaling and the text for display.
function recipeYield(count: number | null, text: string): string | string[] {
  if (count === null) return text
  return [String(count), `${count} ${text || 'Portionen'}`]
}
