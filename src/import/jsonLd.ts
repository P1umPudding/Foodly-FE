// Recipe import (#358): finds the schema.org/Recipe in a page's JSON-LD and reads it into plain fields. Pure, no UI:
// the editor maps the result to a draft (src/editor/imported.ts). Foreign HTML only ever goes through DOMParser, which
// neither runs scripts nor loads anything, and is never put into the live document.
import type { Nutrition } from '../api/protocol'

export type ImportedSection = { name: string; steps: string[] }

export type ImportedRecipe = {
  name: string
  url: string | null
  yieldText: string | null
  portions: number | null
  prepMinutes: number | null
  cookMinutes: number | null
  totalMinutes: number | null
  ingredients: string[]
  sections: ImportedSection[]
  imageUrl: string | null
  author: string | null
  keywords: string[]
  rating: { value: number; count: number | null } | null
  nutrition: Nutrition | null
}

export class NoRecipeError extends Error {
  constructor() {
    super('Kein Rezept gefunden.')
    this.name = 'NoRecipeError'
  }
}

// A pasted page source can be large, but nothing a recipe page needs comes close to this.
export const MAX_SOURCE_LENGTH = 5_000_000

type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const asArray = (v: unknown): unknown[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v])

// Entities and stray markup ("Mehl&nbsp;<b>Type 405</b>") as plain text.
function plainText(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const text = String(value)
  const plain = /[<&]/.test(text) ? (new DOMParser().parseFromString(text, 'text/html').body.textContent ?? '') : text
  return plain.replace(/\s+/g, ' ').trim()
}

function hasType(node: Json, type: string): boolean {
  return asArray(node['@type']).some((t) => typeof t === 'string' && t.replace(/^.*[/:]/, '') === type)
}

// The Recipe may sit at the top, in an array, in @graph or nested (e.g. WebPage.mainEntity).
function findRecipe(node: unknown, depth = 0): Json | null {
  if (depth > 8) return null
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findRecipe(item, depth + 1)
      if (hit) return hit
    }
    return null
  }
  if (!isObject(node)) return null
  if (hasType(node, 'Recipe')) return node
  for (const value of Object.values(node)) {
    if (typeof value === 'object') {
      const hit = findRecipe(value, depth + 1)
      if (hit) return hit
    }
  }
  return null
}

function jsonBlocks(text: string): unknown[] {
  const trimmed = text.trim()
  const sources = /^[[{]/.test(trimmed)
    ? [trimmed]
    : Array.from(
        new DOMParser().parseFromString(text, 'text/html').querySelectorAll('script[type="application/ld+json"]'),
        (script) => script.textContent ?? '',
      )
  const blocks: unknown[] = []
  for (const source of sources) {
    try {
      blocks.push(JSON.parse(source))
    } catch {
      // A broken block (or a page with several) shouldn't hide a good one.
    }
  }
  return blocks
}

// ISO-8601 durations as schema.org uses them: "PT1H30M", "P0DT0H20M", "PT90M".
export function isoMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const m =
    /^P(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i.exec(
      value.trim(),
    )
  if (!m || m.slice(1).every((part) => part === undefined)) return null
  const n = (part: string | undefined) => (part === undefined ? 0 : Number(part.replace(',', '.')))
  const minutes = n(m[1]) * 24 * 60 + n(m[2]) * 60 + n(m[3]) + n(m[4]) / 60
  return minutes > 0 ? Math.round(minutes) : null
}

// A JSON number is taken as it is (4.667 is no 4667); undefined means "not a number, read the text". Negative or
// non-finite values give null, as the text path never reads a sign either.
const jsonNumber = (value: unknown): number | null | undefined =>
  typeof value !== 'number' ? undefined : Number.isFinite(value) && value >= 0 ? value : null

// In text, "12,5 g" and "4.6" are decimals; "1.200 kcal" / "1,200 kcal" (groups of exactly three) are thousands.
const firstNumber = (value: unknown): number | null => {
  const n = jsonNumber(value)
  if (n !== undefined) return n
  const m = /\d+(?:[.,]\d+)*/.exec(plainText(value))
  if (!m) return null
  const raw = m[0]
  if (/^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/.test(raw) && !/^0[.,]/.test(raw)) return Number(raw.replace(/[.,]/g, ''))
  // Mixed separators ("1.250,5", "1.2.3") don't parse: no number rather than NaN.
  const n2 = Number(raw.replace(',', '.'))
  return Number.isNaN(n2) ? null : n2
}

// A rating is never in the thousands: "4.667" is 4.667.
const firstDecimal = (value: unknown): number | null => {
  const n = jsonNumber(value)
  if (n !== undefined) return n
  const m = /\d+(?:[.,]\d+)*/.exec(plainText(value))
  const decimal = m ? Number(m[0].replace(',', '.')) : NaN
  return Number.isNaN(decimal) ? null : decimal
}

function readYield(value: unknown): { yieldText: string | null; portions: number | null } {
  const texts = asArray(value)
    .map(plainText)
    .filter((t) => t !== '')
  // Often both forms: ["4", "4 Portionen"]; the longer one reads better as text.
  const yieldText = texts.sort((a, b) => b.length - a.length)[0] ?? null
  // Only a bare count or one of portions/people is a portion count; "1 Kastenform" stays a size text.
  const portions =
    texts
      .filter((t) => /^\d+\s*(?:portion(?:en)?|personen?|servings?)?$/i.test(t))
      .map(firstNumber)
      .find((n) => n !== null && n >= 1) ?? null
  return { yieldText, portions }
}

function readSteps(value: unknown): string[] {
  return asArray(value).flatMap((item): string[] => {
    if (typeof item === 'string') {
      return item
        .split(/\r?\n/)
        .map(plainText)
        .filter((t) => t !== '')
    }
    if (!isObject(item)) return []
    if (hasType(item, 'HowToSection')) return readSteps(item.itemListElement)
    const text = plainText(item.text ?? item.name)
    return text === '' ? [] : [text]
  })
}

// In source order; consecutive loose steps form one unnamed section.
function readSections(value: unknown): ImportedSection[] {
  const sections: ImportedSection[] = []
  let loose: ImportedSection | null = null
  for (const item of asArray(value)) {
    if (isObject(item) && hasType(item, 'HowToSection')) {
      sections.push({ name: plainText(item.name), steps: readSteps(item.itemListElement) })
      loose = null
    } else {
      const steps = readSteps(item)
      if (steps.length === 0) continue
      if (loose === null) {
        loose = { name: '', steps: [] }
        sections.push(loose)
      }
      loose.steps.push(...steps)
    }
  }
  return sections
}

const namesOf = (value: unknown): string[] =>
  asArray(value)
    .map((v) => (isObject(v) ? plainText(v.name) : plainText(v)))
    .filter((t) => t !== '')

function readImage(value: unknown): string | null {
  for (const item of asArray(value)) {
    const url = typeof item === 'string' ? item : isObject(item) ? item.url : null
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) return url
  }
  return null
}

function readKeywords(recipe: Json): string[] {
  const words = [recipe.recipeCategory, recipe.recipeCuisine, recipe.keywords].flatMap((value) =>
    asArray(value).flatMap((v) => plainText(v).split(',')),
  )
  const seen = new Set<string>()
  return words
    .map((w) => w.trim())
    .filter((w) => {
      const key = w.toLowerCase()
      if (w === '' || seen.has(key)) return false
      seen.add(key)
      return true
    })
}

function readRating(value: unknown): ImportedRecipe['rating'] {
  if (!isObject(value)) return null
  const rating = firstDecimal(value.ratingValue)
  if (rating === null) return null
  return { value: rating, count: firstNumber(value.ratingCount ?? value.reviewCount) }
}

// Per portion (schema.org's servingSize is one portion). Stored only with the four values the type requires.
function readNutrition(value: unknown): Nutrition | null {
  if (!isObject(value)) return null
  const num = (key: string) => firstNumber(value[key])
  const kcal = num('calories')
  const fat = num('fatContent')
  const carbs = num('carbohydrateContent')
  const protein = num('proteinContent')
  if (kcal === null || fat === null || carbs === null || protein === null) return null
  const nutrition: Nutrition = { kcal, fat, carbs, protein }
  const saturatedFat = num('saturatedFatContent')
  const sugar = num('sugarContent')
  const fiber = num('fiberContent')
  // Salt is about 2.5 × sodium. Sodium is usually in mg on German pages ("400 mg"), salt in g.
  const sodium = num('sodiumContent')
  const sodiumGrams = sodium !== null && /mg/i.test(plainText(value.sodiumContent)) ? sodium / 1000 : sodium
  const salt = num('saltContent') ?? (sodiumGrams === null ? null : Math.round(sodiumGrams * 2.5 * 10) / 10)
  if (saturatedFat !== null) nutrition.saturatedFat = saturatedFat
  if (sugar !== null) nutrition.sugar = sugar
  if (fiber !== null) nutrition.fiber = fiber
  if (salt !== null) nutrition.salt = salt
  return nutrition
}

export function extractRecipe(source: string): ImportedRecipe {
  if (source.length > MAX_SOURCE_LENGTH) throw new NoRecipeError()
  const recipe = findRecipe(jsonBlocks(source))
  const name = recipe ? plainText(recipe.name) : ''
  if (!recipe || name === '') throw new NoRecipeError()

  const url = typeof recipe.url === 'string' && /^https?:\/\//i.test(recipe.url) ? recipe.url : null
  return {
    name,
    url,
    ...readYield(recipe.recipeYield),
    prepMinutes: isoMinutes(recipe.prepTime),
    cookMinutes: isoMinutes(recipe.cookTime),
    totalMinutes: isoMinutes(recipe.totalTime),
    ingredients: asArray(recipe.recipeIngredient ?? recipe.ingredients)
      .map(plainText)
      .filter((t) => t !== ''),
    sections: readSections(recipe.recipeInstructions),
    imageUrl: readImage(recipe.image),
    author: namesOf(recipe.author).join(', ') || null,
    keywords: readKeywords(recipe),
    rating: readRating(recipe.aggregateRating),
    nutrition: readNutrition(recipe.nutrition),
  }
}
