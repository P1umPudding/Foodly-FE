// The mock's public recipe links (#516, like Backend #515). `/r/<token>` opens these without creating one first:
// MOCK_PUBLIC_TOKEN shows recipe 1, MOCK_EXPIRED_TOKEN has expired (410), anything else is unknown (404).
import { ApiError } from '../api/http'
import type { Group, Ingredient, PublicLink, PublicRecipe, Recipe, RecipeId, User, UserId } from '../api/protocol'
import { effectiveRole } from './access'

export const MOCK_PUBLIC_TOKEN = 'mock-oeffentlich'
export const MOCK_EXPIRED_TOKEN = 'mock-abgelaufen'
export const MAX_PUBLIC_LINKS = 20

type Data = { users: User[]; groups: Group[]; recipes: Recipe[]; ingredients: Ingredient[] }
type StoredLink = PublicLink & { recipeId: RecipeId; revoked: boolean }

const notFound = (what: string) => new ApiError(`${what} not found`, 404, 'NOT_FOUND', true)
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
    const role = effectiveRole(recipe, data.groups, currentUser)
    if (role !== 'owner' && role !== 'editor')
      throw new ApiError('only owner and editors manage public links', 403, 'FORBIDDEN', true)
    return recipe
  }
  const activeOf = (id: RecipeId) => links.filter((l) => l.recipeId === id && isActive(l))

  function read(token: string): PublicRecipe {
    const link = links.find((l) => l.token === token)
    const recipe = link && data.recipes.find((r) => r.id === link.recipeId)
    if (!link || !recipe) throw notFound('Link')
    if (!isActive(link)) throw new ApiError('link expired or revoked', 410, 'LINK_GONE', true)
    return structuredClone({
      name: recipe.name,
      author: { displayName: data.users.find((u) => u.id === recipe.owner)?.name ?? '' },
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
      default:
        throw new Error(`Unknown mock request: ${type}`)
    }
  }

  return { handle, read }
}
