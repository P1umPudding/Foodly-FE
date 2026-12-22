// Builds an export file (#646): loads the chosen recipes and their images, reports progress, can be aborted. Formats:
// docs/decisions/0010-recipe-file-format.md. Loaded with the dialog, so fflate stays out of the entry chunk.
import { Zip, ZipDeflate, strToU8 } from 'fflate'
import type { Hash, ImageRef, Recipe, RecipeId, UserId } from '../api/protocol'
import { ApiError } from '../api/http'
import { localISODate } from '../planner/dates'
import { FOODLY_FILE, foodlyExport, toExportedRecipe } from './foodlyFormat'
import { toSchemaRecipe, type Catalog } from './schemaOrg'

export type ExportFormat = 'foodly' | 'schema'
export const SCHEMA_FILE = 'recipes.json'

export type ExportProgress = { phase: 'recipes' | 'images'; done: number; total: number }

export type ExportSource = {
  getRecipe: (id: RecipeId) => Promise<Recipe>
  // null: there is no such image (any more).
  getImage: (image: ImageRef, signal: AbortSignal) => Promise<Blob | null>
}

export type ExportResult = {
  file: Blob
  name: string
  recipes: number
  // Deleted or no longer shared since the list was loaded.
  skippedRecipes: number
  missingImages: number
}

const PARALLEL = 4
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
}

// Any failure except a recipe or image that is gone ends the export: a backup must not have gaps nobody hears of.
export async function exportRecipes({
  ids,
  format,
  images: withImages,
  catalog,
  userId,
  source,
  onProgress,
  signal,
  now = new Date(),
}: {
  ids: readonly RecipeId[]
  format: ExportFormat
  images: boolean
  catalog: Catalog
  userId: UserId | null
  source: ExportSource
  onProgress: (progress: ExportProgress) => void
  signal: AbortSignal
  now?: Date
}): Promise<ExportResult> {
  const loaded = await inParallel(
    ids,
    signal,
    (done) => onProgress({ phase: 'recipes', done, total: ids.length }),
    (id) =>
      source.getRecipe(id).catch((e: unknown) => {
        if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return null
        throw e
      }),
  )
  const recipes = loaded.filter((r) => r !== null)

  const zip = zipBuilder(now)
  const paths = new Map<Hash, string>()
  const wanted = withImages ? distinctImages(recipes) : []
  await inParallel(
    wanted,
    signal,
    (done) => onProgress({ phase: 'images', done, total: wanted.length }),
    async (image) => {
      const blob = await source.getImage(image, signal)
      const extension = blob && EXTENSIONS[blob.type]
      if (!extension) return
      const data = new Uint8Array(await blob.arrayBuffer())
      const path = `images/${image.hash}.${extension}`
      zip.addStored(path, data)
      paths.set(image.hash, path)
    },
  )

  const rest = {
    recipes: recipes.length,
    skippedRecipes: ids.length - recipes.length,
    missingImages: wanted.length - paths.size,
  }
  const base = `foodly-rezepte-${localISODate(now)}`

  if (format === 'schema') {
    const json = toJson(recipes.map((r) => toSchemaRecipe(r, catalog, (image) => paths.get(image.hash) ?? null)))
    if (!withImages) return { file: new Blob([json], { type: 'application/json' }), name: `${base}.json`, ...rest }
    zip.addText(SCHEMA_FILE, json)
  } else {
    const exported = recipes.map((r) => toExportedRecipe(onlyImages(r, paths), userId))
    zip.addText(FOODLY_FILE, toJson(foodlyExport(exported, now)))
  }
  return { file: zip.finish(), name: `${base}.zip`, ...rest }
}

const toJson = (value: unknown) => JSON.stringify(value, null, 2)

function distinctImages(recipes: readonly Recipe[]): ImageRef[] {
  const byHash = new Map<Hash, ImageRef>()
  for (const r of recipes) for (const image of [r.mainImage, ...r.images]) if (image) byHash.set(image.hash, image)
  return [...byHash.values()]
}

// The file only refers to images it contains.
function onlyImages(recipe: Recipe, paths: ReadonlyMap<Hash, string>): Recipe {
  const has = (image: ImageRef) => paths.has(image.hash)
  return {
    ...recipe,
    mainImage: recipe.mainImage && has(recipe.mainImage) ? recipe.mainImage : null,
    images: recipe.images.filter(has),
  }
}

// Results in input order. `run` that is under way when `signal` aborts is left to finish unheard: the REST client can't
// cancel a request.
async function inParallel<T, R>(
  items: readonly T[],
  signal: AbortSignal,
  onDone: (done: number) => void,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  let done = 0
  let failed = false
  signal.throwIfAborted()
  if (items.length > 0) onDone(0)
  const worker = async () => {
    while (next < items.length && !failed) {
      const at = next++
      try {
        results[at] = await run(items[at])
      } catch (e) {
        failed = true
        throw e
      }
      signal.throwIfAborted()
      if (!failed) onDone(++done)
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker))
  return results
}

// Streams into a list of pieces, so the photos are in memory once, not twice.
function zipBuilder(now: Date) {
  const pieces: Uint8Array<ArrayBuffer>[] = []
  const zip = new Zip((error, piece) => {
    if (error) throw error
    pieces.push(piece as Uint8Array<ArrayBuffer>)
  })
  const add = (entry: ZipDeflate, data: Uint8Array) => {
    entry.mtime = now
    zip.add(entry)
    entry.push(data, true)
  }
  return {
    // Photos are compressed already. Deflate at level 0, not ZipPassThrough: streaming readers can't tell where a stored
    // entry ends when its size only follows after the data.
    addStored: (path: string, data: Uint8Array) => add(new ZipDeflate(path, { level: 0 }), data),
    addText: (path: string, text: string) => add(new ZipDeflate(path), strToU8(text)),
    finish: (): Blob => {
      zip.end()
      return new Blob(pieces, { type: 'application/zip' })
    },
  }
}
