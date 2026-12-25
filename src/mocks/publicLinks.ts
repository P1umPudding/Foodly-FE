// The mock's public recipe links (#516, like Backend #515). `/r/<token>` opens these without creating one first:
// MOCK_PUBLIC_TOKEN shows recipe 1, MOCK_EXPIRED_TOKEN has expired (410), anything else is unknown (404).
// `/c/<token>` likewise (#881): MOCK_PUBLIC_CATEGORY_TOKEN shows category 1.
import { ApiError } from '../api/http'
import type {
  Ingredient,
  PublicCategory,
  PublicLink,
  PublicRecipe,
  PublicRecipeSource,
  Recipe,
  RecipeId,
  User,
  UserId,
} from '../api/protocol'
import { countingRows, effectiveRole, type MockCategory, type AccessData } from './access'

export const MOCK_PUBLIC_TOKEN = 'mock-oeffentlich'
export const MOCK_EXPIRED_TOKEN = 'mock-abgelaufen'
export const MOCK_PUBLIC_CATEGORY_TOKEN = 'mock-kategorie'
export const MOCK_EXPIRED_CATEGORY_TOKEN = 'mock-kategorie-abgelaufen'
export const MAX_PUBLIC_LINKS = 20

type Data = AccessData & { users: User[]; ingredients: Ingredient[] }
type StoredLink = PublicLink & { recipeId: RecipeId; revoked: boolean }

const notFound = (what: string) => new ApiError(`${what} not found`, 404, 'NOT_FOUND', true)
const gone = () => new ApiError('link expired or revoked', 410, 'LINK_GONE', true)
const isActive = (link: StoredLink) =>
  !link.revoked && (link.expiresAt === null || Date.parse(link.expiresAt) > Date.now())
const toLink = ({ id, token, createdAt, createdBy, expiresAt }: StoredLink): PublicLink => ({
  id,
  token,
  createdAt,
  createdBy,
  expiresAt,
})

export function createPublicLinksMock(data: Data, currentUser: UserId) {
  let nextId = 3
  let links: StoredLink[] = [
    { id: 1, token: MOCK_PUBLIC_TOKEN, recipeId: 1, createdBy: 2, expiresAt: null },
    { id: 2, token: MOCK_EXPIRED_TOKEN, recipeId: 1, createdBy: 1, expiresAt: '2026-01-31T12:00:00Z' },
  ].map((link) => ({ ...link, createdAt: '2026-01-15T12:00:00Z', revoked: false }))

  const managedRecipe = (id: RecipeId): Recipe => {
    const recipe = data.recipes.find((r) => r.id === id)
    if (!recipe) throw notFound('Recipe')
    const role = effectiveRole(recipe, data, currentUser)
    if (role !== 'owner' && role !== 'editor')
      throw new ApiError('only owner and editors manage public links', 403, 'FORBIDDEN', true)
    return recipe
  }
  const activeOf = (id: RecipeId) => links.filter((l) => l.recipeId === id && isActive(l))

  const nameOf = (id: UserId) => data.users.find((u) => u.id === id)?.name ?? ''

  function read(token: string): PublicRecipe {
    const link = links.find((l) => l.token === token)
    const recipe = link && data.recipes.find((r) => r.id === link.recipeId)
    if (!link || !recipe) throw notFound('Link')
    if (!isActive(link)) throw gone()
    return content(recipe)
  }

  function publicCategory(token: string): MockCategory {
    const category = data.categories.find((c) => c.id === 1)
    if (token === MOCK_EXPIRED_CATEGORY_TOKEN) throw gone()
    if (token !== MOCK_PUBLIC_CATEGORY_TOKEN || !category) throw notFound('Link')
    return category
  }

  // Only what its adder may share publicly: the owner and editors of the recipe.
  const publicRecipes = (category: MockCategory): Recipe[] =>
    countingRows(category, data)
      .filter((row) => row.role === 'editor')
      .map((row) => row.recipe)

  function readCategory(token: string): PublicCategory {
    const category = publicCategory(token)
    const { name, color, colorLight, colorDark } = category
    return structuredClone({
      name,
      color,
      colorLight,
      colorDark,
      owner: { displayName: nameOf(category.user) },
      recipes: publicRecipes(category).map(({ id, name, tags, time, workMinutes, overallMinutes, mainImage }) => ({
        id,
        name,
        tags,
        time,
        workMinutes,
        overallMinutes,
        mainImage,
      })),
    })
  }

  function readCategoryRecipe(token: string, id: RecipeId): PublicRecipe {
    const recipe = publicRecipes(publicCategory(token)).find((r) => r.id === id)
    if (!recipe) throw notFound('Recipe')
    return content(recipe)
  }

  const readSource = (source: PublicRecipeSource): PublicRecipe =>
    'recipeToken' in source ? read(source.recipeToken) : readCategoryRecipe(source.categoryToken, source.recipeId)

  function content(recipe: Recipe): PublicRecipe {
    return structuredClone({
      name: recipe.name,
      author: { displayName: nameOf(recipe.owner) },
      tags: recipe.tags,
      source: recipe.source,
      time: recipe.time,
      workMinutes: recipe.workMinutes,
      overallMinutes: recipe.overallMinutes,
      sizeNumber: recipe.sizeNumber,
      sizeText: recipe.sizeText,
      sizeNote: recipe.sizeNote ?? null,
      notes: recipe.notes,
      mainImage: recipe.mainImage,
      images: recipe.images,
      sections: recipe.sections,
      nutrition: recipe.nutrition ?? null,
      updatedAt: recipe.updatedAt,
    })
  }

  // Only the public answer names the plural (#896): its reader has no catalog.
  function withPlurals(recipe: PublicRecipe): PublicRecipe {
    for (const { ingredient } of recipe.sections.flatMap((s) => s.ingredients)) {
      if (!ingredient) continue
      const entry = data.ingredients.find((i) => i.id === ingredient.id)
      Object.assign(ingredient, { plural: entry?.plural ?? null, weightPlural: entry?.weightPlural ?? null })
    }
    return recipe
  }

  function create(id: RecipeId, expiresAt: string | null): PublicLink {
    managedRecipe(id)
    // Written so that an unparseable date (NaN) fails, too.
    if (expiresAt !== null && !(Date.parse(expiresAt) > Date.now()))
      throw new ApiError('expiresAt must be in the future', 400, 'BAD_REQUEST', true)
    if (activeOf(id).length >= MAX_PUBLIC_LINKS)
      throw new ApiError('the recipe already has 20 active links', 409, 'CONFLICT', true)
    const linkId = nextId++
    const link: StoredLink = {
      id: linkId,
      token: `mock-link-${linkId}`,
      recipeId: id,
      createdAt: new Date().toISOString(),
      createdBy: currentUser,
      expiresAt,
      revoked: false,
    }
    links = [link, ...links]
    return toLink(link)
  }

  function handle(type: string, payload: unknown): unknown {
    const p = payload as { id: RecipeId; linkId: number; token: string; expiresAt: string | null }
    switch (type) {
      case 'publicLinks.list':
        managedRecipe(p.id)
        return activeOf(p.id).map(toLink)
      case 'publicLinks.create':
        return create(p.id, p.expiresAt)
      case 'publicLinks.delete': {
        managedRecipe(p.id)
        const link = links.find((l) => l.id === p.linkId && l.recipeId === p.id)
        if (!link) throw notFound('Link')
        link.revoked = true
        return undefined
      }
      case 'publicLinks.read':
        return withPlurals(read(p.token))
      case 'publicLinks.readCategory':
        return readCategory(p.token)
      case 'publicLinks.readCategoryRecipe':
        return withPlurals(readCategoryRecipe(p.token, p.id))
      default:
        throw new Error(`Unknown mock request: ${type}`)
    }
  }

  return { handle, readSource }
}
