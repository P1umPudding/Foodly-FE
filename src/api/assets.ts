// Resolve backend asset hashes/ids to URLs, the single place for the backend's
// asset routes. Mock data maps to files served from /public.

import { apiUrl, rest } from './rest'
import type { ImageRef, Tag } from './protocol'
import { TAG_ICON_REF, tagIconRef } from './tags'

const USE_MOCKS = import.meta.env.VITE_MOCK === '1'

// Public assets live under Vite's base (a sub-path in the Skaile preview).
const publicUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`

const tagIconPath = (tag: Tag) => `/tags/${encodeURIComponent(tag.id)}/icon`

// The REST URL needs the bearer, which <img> doesn't send, so it never goes into
// an <img src> directly: components render the object URL from loadTagIcon.
export function tagImageSrc(tag: Tag): string {
  return USE_MOCKS
    ? publicUrl(`tags/${tag.svg ?? tagIconRef(tag)?.slice('svg:'.length)}.svg`)
    : apiUrl(tagIconPath(tag))
}

// Icons the backend serves (`/tags/:id/icon`): a tag with `svg`, or a variant with an `svg:` ref (#695), also as a
// token without a catalog entry.
const servedIcon = (tag: Tag) => tag.svg !== null || !!tagIconRef(tag)?.startsWith('svg:')

// The one place that resolves a symbol ref to its source (#768). `lucide`/`tabler`/`fluent` refs are static files the
// build puts under public/tag-icons/ (#767), same origin, no bearer. A line icon is a <symbol> in its set's sprite, one
// per first character of the name (#793, `lineSpriteChunk`/`lineSymbolId` in scripts/build-tag-icons.mjs: keep in step);
// its URL is what <use href> takes (`lucide/l.svg#i-leaf`). An emoji is its own file for an <img src>
// (`fluent/1f331.svg`). Any other ref (`svg:` included, see servedIcon) has no static file.
export function iconUrl(ref: string): string | null {
  if (!TAG_ICON_REF.test(ref)) return null
  const [set, name] = ref.split(':')
  if (set === 'fluent') return publicUrl(`tag-icons/fluent/${name}.svg`)
  return publicUrl(`tag-icons/${set}/${name[0]}.svg#i-${name}`)
}

// A file of the icon build (manifest, indexes), for src/api/tagIcons.ts.
export const tagIconFileUrl = (path: string) => publicUrl(`tag-icons/${path}`)

const staticIcon = (tag: Tag) => {
  const ref = tag.svg === null ? tagIconRef(tag) : null
  return ref ? iconUrl(ref) : null
}

// A sprite loads with 200 even when the symbol isn't in it (an unknown or renamed name, a stale cached sprite), and a
// <use> on a missing id fires no `error`: so the ids of each sprite are read once (the browser then takes the file
// from its cache, or the service worker's) and a missing symbol falls back like a broken file. undefined = not read
// yet; null = the sprite failed to load.
const spriteIds = new Map<string, Set<string> | null>()
const spriteLoads = new Map<string, Promise<void>>()
const SYMBOL_ID = /<symbol id="([^"]+)"/g

const spriteOf = (url: string) => {
  const at = url.indexOf('#')
  return at < 0 ? null : { file: url.slice(0, at), id: url.slice(at + 1) }
}

function loadSpriteIds(file: string): Promise<void> {
  let load = spriteLoads.get(file)
  if (!load) {
    load = fetch(file)
      .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`${response.status}`))))
      .then((text) => new Set([...text.matchAll(SYMBOL_ID)].map((m) => m[1])))
      .catch(() => null)
      .then((ids) => {
        spriteIds.set(file, ids)
        tagIconListeners.forEach((notify) => notify())
      })
    spriteLoads.set(file, load)
  }
  return load
}

// A static icon's URL once it is known to exist; undefined while its sprite is read.
function staticIconState(url: string): string | null | undefined {
  const sprite = spriteOf(url)
  if (!sprite) return url
  if (!spriteIds.has(sprite.file)) return undefined
  return spriteIds.get(sprite.file)?.has(sprite.id) ? url : null
}

// Keyed by id and hash, so a replaced icon gets a fresh entry. Object URLs are
// never revoked: there is at most one per tag. Failures stay cached as null for
// the session (a reload retries) instead of refetching on every render.
const tagIconLoads = new Map<string, Promise<string | null>>()
const tagIconResults = new Map<string, string | null>()
const tagIconKey = (tag: Tag) => `${tag.id}\u0000${tag.svg}`

// Every TagIcon of a tag re-reads the cache when a load settles or an image
// turns out broken, so one failure never shows as a broken image elsewhere.
const tagIconListeners = new Set<() => void>()
const settleTagIcon = (key: string, src: string | null) => {
  tagIconResults.set(key, src)
  tagIconListeners.forEach((notify) => notify())
}

export function subscribeTagIcons(notify: () => void): () => void {
  tagIconListeners.add(notify)
  return () => tagIconListeners.delete(notify)
}

// Object URLs run in the app's origin when opened directly, so they are only made for these types (#498); anything
// else counts as a failed load. SVG only for tag icons, which are only ever rendered in an <img>.
const RASTER_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const SVG = 'image/svg+xml'
const mimeOf = (type: string) => type.split(';')[0].trim().toLowerCase()
const SNIFF_BYTES = 1024

// A body without a type (or a generic one) is recognised by its first bytes instead (an SVG by its first KB).
function sniffImageType(head: Uint8Array, svg: boolean): string | null {
  const startsWith = (...bytes: number[]) => bytes.every((b, i) => head[i] === b)
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (startsWith(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...head.subarray(8, 12)) === 'WEBP') return 'image/webp'
  const text = svg ? new TextDecoder().decode(head.subarray(0, SNIFF_BYTES)) : ''
  return svg && /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s/>]/i.test(text) ? SVG : null
}

export function imageType(type: string, head: Uint8Array, { svg = false } = {}): string | null {
  const mime = mimeOf(type)
  if (mime === '' || mime === 'application/octet-stream') return sniffImageType(head, svg)
  return RASTER_TYPES.includes(mime) || (svg && mime === SVG) ? mime : null
}

// The backend sends image/svg+xml; an untyped SVG blob wouldn't render in an <img>, hence the explicit type.
async function tagIconBlob(blob: Blob): Promise<Blob> {
  const type = imageType(blob.type, new Uint8Array(await blob.slice(0, SNIFF_BYTES).arrayBuffer()), { svg: true })
  if (!type) throw new Error(`tag icon of type ${blob.type}`)
  return new Blob([blob], { type })
}

// undefined = not settled yet; null = no icon, the load failed or the image is broken.
export function peekTagIcon(tag: Tag): string | null | undefined {
  const key = tagIconKey(tag)
  if (tagIconResults.has(key)) return tagIconResults.get(key)
  const file = staticIcon(tag)
  if (file) return staticIconState(file)
  if (!servedIcon(tag)) return null
  return USE_MOCKS ? tagImageSrc(tag) : undefined
}

export function loadTagIcon(tag: Tag): Promise<string | null> {
  const known = peekTagIcon(tag)
  if (known !== undefined) return Promise.resolve(known)
  const sprite = spriteOf(staticIcon(tag) ?? '')
  if (sprite) return loadSpriteIds(sprite.file).then(() => peekTagIcon(tag) ?? null)
  const key = tagIconKey(tag)
  let load = tagIconLoads.get(key)
  if (!load) {
    load = rest
      .getBlob(tagIconPath(tag))
      .then(tagIconBlob)
      .then((blob) => URL.createObjectURL(blob))
      .catch(() => null)
      .then((src) => {
        settleTagIcon(key, src)
        return src
      })
    tagIconLoads.set(key, load)
  }
  return load
}

// For an <img> that failed to render (e.g. invalid SVG, missing mock file).
export function markTagIconBroken(tag: Tag): void {
  settleTagIcon(tagIconKey(tag), null)
}

// On sign-out (another user may follow) and in tests, where the module state would leak between cases.
export function resetTagIconCache(): void {
  tagIconLoads.clear()
  tagIconResults.clear()
  spriteIds.clear()
  spriteLoads.clear()
}

// Dev-only: map mock image ids → public asset URLs. Any raster/vector format
// works (the browser <img> doesn't care) — id 1 is a real .png, id 2 a .png.
// REST mode never reads it.
const DEV_RECIPE_IMAGE: Record<number, string> = {
  1: publicUrl('recipes/1.png'),
  2: publicUrl('recipes/cake.png'), // transparent PNG — test fixture for the image backdrop (Schokokuchen)
}

// Backend images are served by hash; GET /images/{hash} is public (Backend PR #20), so <img> needs no bearer.
const backendImageUrl = (hash: string) => apiUrl(`/images/${encodeURIComponent(hash)}`)

export function recipeImageSrc(image: ImageRef): string {
  if (!USE_MOCKS) return backendImageUrl(image.hash)
  return DEV_RECIPE_IMAGE[image.id] ?? publicUrl(`recipes/${image.id}.svg`)
}

export function imageName(image: ImageRef): string {
  return image.name ?? `Bild ${image.id}`
}

// Until the backend has a user list (B2), REST user data is the mock list, so its hashes 404 here; the
// avatar then falls back to the initial.
export function userImageSrc(hash: string): string {
  if (!USE_MOCKS) return backendImageUrl(hash)
  return mockUserImages.get(hash) ?? publicUrl(`users/${hash}.svg`)
}

// Mock mode has no server to serve an uploaded profile picture (#576); the page keeps it as an object URL.
const mockUserImages = new Map<string, string>()
export function registerMockUserImage(hash: string, image: Blob): void {
  mockUserImages.set(hash, URL.createObjectURL(image))
}
