// A recipe file (#647) as a list of recipes ready to import: our own export or schema.org/Recipe, as JSON, ZIP or a
// saved web page. Formats: docs/decisions/0010-recipe-file-format.md. What a file is, its content decides, not its name.
// Loaded with the import dialog, so fflate stays out of the entry chunk.
import { imageType } from '../api/assets'
import type { ImageRef } from '../api/protocol'
import type { ImageReader, ImportedDraft } from '../editor/imported'
import { importedFromExport, importedFromPage, importedFromSchema, type ImportCatalog } from '../editor/importedFile'
import { SCHEMA_FILE } from '../export/exportRecipes'
import { FOODLY_FILE, FOODLY_FORMAT, FOODLY_VERSION, isFoodlyExport } from '../export/foodlyFormat'
import { extractRecipes, jsonBlocks } from './jsonLd'
import { isZip, readZip, ZipError, type ZipEntry } from './zipFile'

const MB = 1024 * 1024
export const MAX_ZIP_BYTES = 500 * MB
export const MAX_TEXT_BYTES = 50 * MB
const MAX_IMAGE_BYTES = 50 * MB

export type FileRecipe = {
  name: string
  // Read one at a time, when it is this recipe's turn. null: not in the file, or no image.
  images: ImageReader[]
  // An image on the web, fetched by the server like the URL import's.
  imageUrl: string | null
  toImport: (catalog: ImportCatalog) => ImportedDraft
}

type ErrorKind =
  | 'zip-too-large'
  | 'text-too-large'
  | 'broken'
  | 'encrypted'
  | 'newer-version'
  | 'no-recipe'
  | 'unreadable'

const MESSAGES: Record<ErrorKind, string> = {
  'zip-too-large': 'Die Datei ist zu groß. ZIP-Dateien dürfen höchstens 500 MB haben.',
  'text-too-large': 'Die Datei ist zu groß. Die Rezeptdaten dürfen ohne Bilder höchstens 50 MB haben.',
  broken: 'Die Datei ist beschädigt und lässt sich nicht lesen.',
  encrypted: 'Die ZIP-Datei ist mit einem Passwort geschützt. Bitte entpacke sie zuerst.',
  'newer-version': 'Die Datei stammt aus einer neueren Version von Foodly. Bitte aktualisiere die App.',
  'no-recipe': 'In dieser Datei wurde kein Rezept gefunden.',
  unreadable: 'Die Datei konnte nicht gelesen werden. Wurde sie verschoben oder gelöscht?',
}

export class RecipeFileError extends Error {
  constructor(readonly kind: ErrorKind) {
    super(MESSAGES[kind])
    this.name = 'RecipeFileError'
  }
}

export async function readRecipeFile(file: Blob): Promise<FileRecipe[]> {
  const recipes = await read(file).catch(unreadable)
  if (recipes.length === 0) throw new RecipeFileError('no-recipe')
  return recipes
}

// The browser's own errors for a file moved or deleted meanwhile are English and technical.
function unreadable(e: unknown): never {
  throw e instanceof DOMException ? new RecipeFileError('unreadable') : e
}

async function read(file: Blob): Promise<FileRecipe[]> {
  if (await isZip(file)) {
    if (file.size > MAX_ZIP_BYTES) throw new RecipeFileError('zip-too-large')
    return fromZip(file)
  }
  if (file.size > MAX_TEXT_BYTES) throw new RecipeFileError('text-too-large')
  const text = decode(new Uint8Array(await file.arrayBuffer()))
  return isJson(text) ? fromJson(text, NO_IMAGES) : fromPage(text)
}

const isJson = (text: string) => /^\s*[[{]/.test(text)

type ImageSource = { byPath: (path: string) => ZipEntry | undefined; byHash: (hash: string) => ZipEntry | undefined }
const NO_IMAGES: ImageSource = { byPath: () => undefined, byHash: () => undefined }

async function fromZip(file: Blob): Promise<FileRecipe[]> {
  try {
    const entries = await readZip(file)
    const json = findJson(entries)
    if (!json) return []
    const folder = json.path.slice(0, json.path.lastIndexOf('/') + 1)
    const paths = new Map(entries.map((entry) => [entry.path, entry]))
    const hashes = new Map(
      entries.flatMap((entry) => {
        const name = entry.path.startsWith(`${folder}images/`) ? entry.path.slice(`${folder}images/`.length) : ''
        const dot = name.lastIndexOf('.')
        return dot > 0 ? [[name.slice(0, dot), entry] as const] : []
      }),
    )
    const text = decode(await json.read(MAX_TEXT_BYTES))
    return fromJson(text, {
      byPath: (path) => {
        const plain = path.replace(/^(?:\.\/)+/, '')
        return paths.get(folder + plain) ?? paths.get(folder + percentDecoded(plain))
      },
      byHash: (hash) => hashes.get(hash),
    })
  } catch (e) {
    if (!(e instanceof ZipError)) throw e
    throw new RecipeFileError(e.kind === 'too-large' ? 'text-too-large' : e.kind)
  }
}

// Also one folder down: unpacking and packing again often adds one. Not macOS' shadow copies („__MACOSX/._recipes.json“).
function findJson(entries: readonly ZipEntry[]): ZipEntry | undefined {
  const depth = (entry: ZipEntry) => entry.path.split('/').length
  return [FOODLY_FILE, SCHEMA_FILE]
    .map(
      (name) =>
        entries.filter((e) => e.path === name || e.path.endsWith(`/${name}`)).sort((a, b) => depth(a) - depth(b))[0],
    )
    .find((entry) => entry !== undefined)
}

function percentDecoded(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

function fromJson(text: string, source: ImageSource): FileRecipe[] {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new RecipeFileError('broken')
  }
  if (typeof value === 'object' && value !== null && 'format' in value && value.format === FOODLY_FORMAT) {
    if ('version' in value && typeof value.version === 'number' && value.version > FOODLY_VERSION)
      throw new RecipeFileError('newer-version')
    if (!isFoodlyExport(value)) throw new RecipeFileError('broken')
    return value.recipes.map((recipe) => {
      const refs: ImageRef[] = recipe.mainImage ? [recipe.mainImage, ...recipe.images] : recipe.images
      return {
        name: recipe.name,
        images: refs.map(({ hash }) => imageReader(source.byHash(hash))),
        imageUrl: null,
        toImport: (catalog) => importedFromExport(recipe, catalog),
      }
    })
  }
  return extractRecipes([value]).map((recipe) => ({
    name: recipe.name,
    images: recipe.imagePaths.map((path) => imageReader(source.byPath(path))),
    imageUrl: recipe.imageUrl,
    toImport: (catalog) => importedFromSchema(recipe, catalog),
  }))
}

function fromPage(html: string): FileRecipe[] {
  // Some pages carry the same recipe in two blocks.
  const recipes = new Map(extractRecipes(jsonBlocks(html)).map((recipe) => [JSON.stringify(recipe), recipe]))
  return [...recipes.values()].map((recipe) => ({
    name: recipe.name,
    // A saved page's own picture files lie next to it, out of reach.
    images: [],
    imageUrl: recipe.imageUrl,
    toImport: (catalog) => importedFromPage(recipe, catalog),
  }))
}

const imageReader =
  (entry: ZipEntry | undefined): ImageReader =>
  async () => {
    if (!entry) return null
    // One damaged image must not cost the recipe.
    const data = await entry.read(MAX_IMAGE_BYTES).catch((e: unknown) => {
      if (e instanceof ZipError) return null
      return unreadable(e)
    })
    // SVG only comes from an export of the mock data; the server refuses it.
    const type = data && imageType('', data, { svg: true })
    return type ? new Blob([data], { type }) : null
  }

// Saved pages are not always UTF-8; the byte order mark goes with the decoding.
function decode(data: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1252').decode(data)
  }
}
