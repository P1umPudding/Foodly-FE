import { parseTagId } from '../../api/tags'
import type { PublicCategoryRecipe, PublicRecipe, Tag } from '../../api/protocol'
import { TAG_TOKEN } from '../../lib/tagTokens'

// The tag catalog needs a session. Every tag the answer names counts as known instead, so a token reads as its name
// (`{Portionen}` → „Portionen“) and not as literal braces.
export function tagsOf(recipes: (PublicRecipe | PublicCategoryRecipe)[]): Tag[] {
  const ids = new Set(recipes.flatMap((r) => r.tags))
  const collect = (value: unknown) => {
    if (typeof value === 'string') for (const [, , id] of value.matchAll(TAG_TOKEN)) ids.add(id)
    else if (value !== null && typeof value === 'object') Object.values(value).forEach(collect)
  }
  collect(recipes)
  // The operator's own icons (`svg:<hash>`) come from a route that needs a session, so those tags keep their name only.
  return [...ids].map((id) => ({ id, svg: null, ...(parseTagId(id).icon?.startsWith('svg:') && { icon: null }) }))
}
