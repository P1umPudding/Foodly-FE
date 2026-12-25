// The mock's public recipe links (#516, like Backend #515). `/r/<token>` opens these without creating one first:
// MOCK_PUBLIC_TOKEN shows recipe 1, MOCK_EXPIRED_TOKEN has expired (410), anything else is unknown (404).
// `/c/<token>` likewise (#881): MOCK_PUBLIC_CATEGORY_TOKEN shows category 8, which user 1 isn't in.
import { ApiError } from '../api/http'
import type {
  Ingredient,
  PublicCategory,
  PublicLink,
  PublicRecipe,
  PublicRecipeSource,
  Recipe,
  RecipeId,
  ShareTarget,
  User,
  UserCategoryId,
  UserId,
} from '../api/protocol'
import { countingRows, requireLinkManager, type MockCategory, type AccessData } from './access'

export const MOCK_PUBLIC_TOKEN = 'mock-oeffentlich'
export const MOCK_EXPIRED_TOKEN = 'mock-abgelaufen'
export const MOCK_PUBLIC_CATEGORY_TOKEN = 'mock-kategorie'
export const MOCK_EXPIRED_CATEGORY_TOKEN = 'mock-kategorie-abgelaufen'
export const MAX_PUBLIC_LINKS = 20

type Data = AccessData & { users: User[]; ingredients: Ingredient[] }
type StoredLink = PublicLink & { target: ShareTarget; revoked: boolean }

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
  let nextId = 5
  const recipe1 = { kind: 'recipe', id: 1 } as const
  const category8 = { kind: 'category', id: 8 } as const
  let links: StoredLink[] = [
    { id: 1, token: MOCK_PUBLIC_TOKEN, target: recipe1, createdBy: 2, expiresAt: null },
    { id: 2, token: MOCK_EXPIRED_TOKEN, target: recipe1, createdBy: 1, expiresAt: '2026-01-31T12:00:00Z' },
    { id: 3, token: MOCK_PUBLIC_CATEGORY_TOKEN, target: category8, createdBy: 3, expiresAt: null },
    { id: 4, token: MOCK_EXPIRED_CATEGORY_TOKEN, target: category8, createdBy: 3, expiresAt: '2026-01-31T12:00:00Z' },
  ].map((link) => ({ ...link, createdAt: '2026-01-15T12:00:00Z', revoked: false }))

  const isFor = (link: StoredLink, { kind, id }: ShareTarget) => link.target.kind === kind && link.target.id === id
  const activeOf = (target: ShareTarget) => links.filter((l) => isFor(l, target) && isActive(l))
  const hasCategoryLink = (id: UserCategoryId) => activeOf({ kind: 'category', id }).length > 0

  // 404 for a link of the other kind, too.
  function opened(token: string, kind: ShareTarget['kind']): number {
    const link = links.find((l) => l.token === token && l.target.kind === kind)
    if (!link) throw notFound('Link')
    if (!isActive(link)) throw gone()
    return link.target.id
  }

  const nameOf = (id: UserId) => data.users.find((u) => u.id === id)?.name ?? ''

  function read(token: string): PublicRecipe {
    const id = opened(token, 'recipe')
    const recipe = data.recipes.find((r) => r.id === id)
    if (!recipe) throw notFound('Link')
    return content(recipe)
  }

  function publicCategory(token: string): MockCategory {
    const id = opened(token, 'category')
    const category = data.categories.find((c) => c.id === id)
    if (!category) throw notFound('Link')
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

  function create(target: ShareTarget, expiresAt: string | null): PublicLink {
    // Written so that an unparseable date (NaN) fails, too.
    if (expiresAt !== null && !(Date.parse(expiresAt) > Date.now()))
      throw new ApiError('expiresAt must be in the future', 400, 'BAD_REQUEST', true)
    if (activeOf(target).length >= MAX_PUBLIC_LINKS)
      throw new ApiError('there are already 20 active links', 409, 'CONFLICT', true)
    const linkId = nextId++
    const link: StoredLink = {
      id: linkId,
      token: `mock-link-${linkId}`,
      target,
      createdAt: new Date().toISOString(),
      createdBy: currentUser,
      expiresAt,
      revoked: false,
    }
    links = [link, ...links]
    return toLink(link)
  }

  function handle(type: string, payload: unknown): unknown {
    const p = payload as {
      kind?: ShareTarget['kind']
      id: number
      linkId: number
      token: string
      expiresAt: string | null
    }
    const target: ShareTarget = { kind: p.kind ?? 'recipe', id: p.id }
    switch (type) {
      case 'publicLinks.list':
        requireLinkManager(target, data, currentUser)
        return activeOf(target).map(toLink)
      case 'publicLinks.create':
        requireLinkManager(target, data, currentUser)
        return create(target, p.expiresAt)
      case 'publicLinks.delete': {
        requireLinkManager(target, data, currentUser)
        const link = links.find((l) => l.id === p.linkId && isFor(l, target))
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

  return { handle, readSource, hasCategoryLink }
}
