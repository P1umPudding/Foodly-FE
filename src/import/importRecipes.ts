// Creates several recipes from a file (#647), one after another: the server links ingredients and creates tags per
// recipe, and two at once could race for the same new tag.
import { ApiError } from '../api/http'
import type { CreateRecipe, Hash, ImageRef, Recipe, RecipeId } from '../api/protocol'
import { addImage, toCreateRecipe, type Draft } from '../editor/draft'
import { draftFromImported, importedNutrition } from '../editor/imported'
import type { ImportCatalog } from '../editor/importedFile'
import { errorMessage } from '../lib/errorMessage'
import type { FileRecipe } from './recipeFile'
import { patiently, refused } from './uploads'

export type ImportTarget = {
  createRecipe: (input: CreateRecipe) => Promise<Recipe>
  uploadImage: (file: Blob) => Promise<ImageRef>
  importImage: (url: string, signal: AbortSignal) => Promise<ImageRef>
  deleteImage: (hash: Hash) => Promise<void>
  rateImported: (id: RecipeId, rating: number) => Promise<void>
}

export type FailedRecipe = { recipe: FileRecipe; message: string }
export type ImportOutcome = {
  imported: number
  // Images a created recipe goes without.
  missingImages: number
  // Own ratings that could not be set; their recipes count as imported (#831).
  missingRatings: number
  failed: FailedRecipe[]
  // Not tried any more after an abort.
  remaining: FileRecipe[]
}

export const OFFLINE_TEXT = 'Importieren geht nur mit Internetverbindung.'
// The request went out, but no answer says what became of it.
export const UNCLEAR_TEXT = 'Keine klare Antwort vom Server. Vielleicht ist das Rezept trotzdem schon angelegt.'

// Resolves after an abort too, once the recipe under way has settled: a create that was sent can't be taken back, so
// only then is it known what exists.
export async function importRecipes({
  recipes,
  catalog,
  target,
  isOffline,
  onProgress,
  signal,
}: {
  recipes: readonly FileRecipe[]
  catalog: ImportCatalog
  target: ImportTarget
  isOffline: () => boolean
  onProgress: (done: number) => void
  signal: AbortSignal
}): Promise<ImportOutcome> {
  const outcome: ImportOutcome = { imported: 0, missingImages: 0, missingRatings: 0, failed: [], remaining: [] }
  onProgress(0)
  for (const [i, recipe] of recipes.entries()) {
    try {
      signal.throwIfAborted()
      if (isOffline()) throw new Error(OFFLINE_TEXT)
      const { missingImages, rated } = await importOne(recipe, catalog, target, isOffline, signal)
      outcome.missingImages += missingImages
      if (!rated) outcome.missingRatings++
      outcome.imported++
    } catch (e) {
      // Not just any failure after an abort: a create whose answer was lost still has to be named.
      if (signal.aborted && e === signal.reason) {
        outcome.remaining = recipes.slice(i)
        return outcome
      }
      outcome.failed.push({ recipe, message: errorMessage(e, 'unbekannter Fehler') })
    }
    onProgress(i + 1)
  }
  return outcome
}

async function importOne(
  recipe: FileRecipe,
  catalog: ImportCatalog,
  target: ImportTarget,
  isOffline: () => boolean,
  signal: AbortSignal,
): Promise<{ missingImages: number; rated: boolean }> {
  const imported = recipe.toImport(catalog)
  let draft: Draft = draftFromImported(imported)
  const uploaded: ImageRef[] = []
  let missing = 0
  let created: Recipe
  const add = async (upload: () => Promise<ImageRef | null>) => {
    signal.throwIfAborted()
    const image = await patiently(upload, signal).catch((e: unknown) => {
      if (refused(e)) return null
      throw e
    })
    if (image === null) {
      missing++
      return
    }
    // The same bytes get the same image: a file may list one twice.
    if (uploaded.some(({ id }) => id === image.id)) return
    uploaded.push(image)
    draft = addImage(draft, image)
  }
  try {
    const { imageUrl } = recipe
    if (imageUrl !== null) {
      // A web page that is gone must not make its recipe impossible to import; its address stays in the note.
      await add(() =>
        target.importImage(imageUrl, signal).catch((e: unknown) => {
          if (e instanceof ApiError && e.status !== 401 && e.status !== 429) return null
          throw e
        }),
      )
    }
    for (const read of recipe.images) {
      await add(async () => {
        const image = await read()
        return image && (await target.uploadImage(image))
      })
    }
    signal.throwIfAborted()
    if (isOffline()) throw new Error(OFFLINE_TEXT)
    const body = toCreateRecipe(draft)
    const nutrition = importedNutrition(imported, body)
    created = await patiently(() => target.createRecipe({ ...body, ...(nutrition && { nutrition }) }), signal).catch(
      (e: unknown) => {
        if (signal.aborted && e === signal.reason) throw e
        throw e instanceof ApiError && e.status < 500 ? e : new Error(UNCLEAR_TEXT)
      },
    )
  } catch (e) {
    // Best effort, like the editor's own cleanup; the server keeps an image another recipe uses. Awaited: the next recipe
    // may upload the same one.
    await Promise.allSettled(uploaded.map((image) => target.deleteImage(image.hash)))
    throw e
  }
  // Outside the try, and never thrown: the recipe exists now, and trying again would create it twice. Also after an
  // abort, which lets the recipe under way finish.
  const { rating } = imported
  const rated =
    rating === undefined ||
    (await patiently(() => target.rateImported(created.id, rating), signal).then(
      () => true,
      () => false,
    ))
  return { missingImages: missing, rated }
}
