// Writes made while they can't reach the server: the change waits in the queue, the device's copy shows it at once.
// Such a copy carries no `syncVersion`: a version always stands for exactly the server's content, so whatever happens to
// the queued change (uploaded, refused, dropped), the next sync loads the recipe (#625).
import type { CreateRecipe, Ingredient, Recipe, RecipeId } from '../protocol'
import { cacheRecipe, readCachedRecipe, readCatalog } from './cache'
import { toLocalRecipe } from './localRecipe'
import { enqueue, type NewOp } from './queue'

export async function queueRecipeWrite(
  userId: number,
  id: RecipeId,
  input: CreateRecipe,
  op: NewOp,
  signal?: AbortSignal,
): Promise<Recipe> {
  const [base, ingredients] = await Promise.all([
    readCachedRecipe(userId, id),
    readCatalog<Ingredient[]>(userId, 'ingredients'),
  ])
  // The op may land under the real id if the recipe's create finished uploading meanwhile; the copy follows it.
  const queuedAs = (await enqueue(userId, op, signal)) ?? id
  const recipe = toLocalRecipe(
    queuedAs,
    input,
    base ?? (await readCachedRecipe(userId, queuedAs)),
    ingredients ?? [],
    userId,
  )
  await cacheRecipe(userId, recipe)
  return recipe
}

export async function queueRating(userId: number, id: RecipeId, rating: number | null): Promise<Recipe> {
  const base = await readCachedRecipe(userId, id)
  if (!base) throw new Error('Offline nicht verfügbar')
  const others = base.rating.filter((r) => r.user !== userId)
  // Like an edit: the rating is not the server's state yet, so the copy loses its version (#625).
  const { syncVersion: _, ...content } = base
  const recipe: Recipe = { ...content, rating: rating === null ? others : [...others, { user: userId, rating }] }
  await enqueue(userId, { kind: 'rating', id, rating })
  await cacheRecipe(userId, recipe)
  return recipe
}
