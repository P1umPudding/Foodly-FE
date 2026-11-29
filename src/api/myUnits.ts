// Units used in the current user's own recipes, for the glossary filter (#350). No backend source yet (follow-up
// #379): search returns previews without sections, so the REST branch remembers the units of own recipes as they are
// opened and adds the own recipes in the offline cache. Incomplete by design, hence the DemoHint on the page. Own
// module so src/api/index.ts loads it on demand.

import { isRecord, stubStore, stubUserId } from './stubs'
import { listCachedRecipes } from './offline'
import { unitsOf } from '../glossary/units'
import type { Recipe, RecipeId } from './protocol'

// { [userId]: { [recipeId]: string[] } }; a recipe's entry is replaced on every open, so removed units drop out.
const MY_UNITS_KEY = 'myUnits'

export function recordMyUnits(recipe: Recipe): void {
  const user = stubUserId()
  if (user === null || recipe.owner !== user) return
  const store = stubStore.read<Record<string, unknown>>(MY_UNITS_KEY, {})
  const stored = store[user]
  const mine = isRecord(stored) ? { ...stored } : {}
  mine[recipe.id] = [...new Set(unitsOf(recipe))]
  stubStore.write(MY_UNITS_KEY, { ...store, [user]: mine })
}

export function forgetMyUnits(recipeId: RecipeId): void {
  const user = stubUserId()
  if (user === null) return
  const store = stubStore.read<Record<string, unknown>>(MY_UNITS_KEY, {})
  const stored = store[user]
  if (!isRecord(stored) || !(recipeId in stored)) return
  const mine = { ...stored }
  delete mine[recipeId]
  stubStore.write(MY_UNITS_KEY, { ...store, [user]: mine })
}

export async function readMyUnits(): Promise<string[]> {
  const user = stubUserId()
  if (user === null) return []
  const stored = stubStore.read<Record<string, unknown>>(MY_UNITS_KEY, {})[user]
  const recorded = isRecord(stored)
    ? Object.values(stored).flatMap((v) => (Array.isArray(v) ? v.filter((u) => typeof u === 'string') : []))
    : []
  // No IndexedDB (or a blocked one) just means no cached recipes.
  const cached = await listCachedRecipes(user).catch((): Recipe[] => [])
  const fromCache = cached.filter((r) => r.owner === user).flatMap(unitsOf)
  return [...new Set([...recorded, ...fromCache])]
}
