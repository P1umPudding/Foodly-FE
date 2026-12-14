// Resolve backend asset hashes/ids to URLs, the single place for the backend's
// asset routes. Mock data maps to files served from /public.

import { apiUrl, rest } from './rest'
import type { ImageRef, Tag } from './protocol'

const USE_MOCKS = import.meta.env.VITE_MOCK === '1'

// Public assets live under Vite's base (a sub-path in the Skaile preview).
const publicUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`

const tagIconPath = (tag: Tag) => `/tags/${encodeURIComponent(tag.id)}/icon`

// The REST URL needs the bearer, which <img> doesn't send, so it never goes into
// an <img src> directly: components render the object URL from loadTagIcon.
export function tagImageSrc(tag: Tag): string {
  return USE_MOCKS ? publicUrl(`tags/${tag.svg}.svg`) : apiUrl(tagIconPath(tag))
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

export function safeImageType(type: string, { svg = false } = {}): string | null {
  const mime = type.split(';')[0].trim().toLowerCase()
  return RASTER_TYPES.includes(mime) || (svg && mime === 'image/svg+xml') ? mime : null
}

// The backend sends image/svg+xml, but an untyped SVG blob wouldn't render in an <img>; raster formats are sniffed
// from their bytes either way.
function tagIconBlob(blob: Blob): Blob {
  const untyped = blob.type === '' || blob.type === 'application/octet-stream'
  const type = untyped ? 'image/svg+xml' : safeImageType(blob.type, { svg: true })
  if (!type) throw new Error(`tag icon of type ${blob.type}`)
  return new Blob([blob], { type })
}

// undefined = not settled yet; null = no icon, the load failed or the image is broken.
export function peekTagIcon(tag: Tag): string | null | undefined {
  if (tag.svg === null) return null
  const key = tagIconKey(tag)
  if (tagIconResults.has(key)) return tagIconResults.get(key)
  return USE_MOCKS ? tagImageSrc(tag) : undefined
}

export function loadTagIcon(tag: Tag): Promise<string | null> {
  const known = peekTagIcon(tag)
  if (known !== undefined) return Promise.resolve(known)
  const key = tagIconKey(tag)
  let load = tagIconLoads.get(key)
  if (!load) {
    load = rest
      .getBlob(tagIconPath(tag))
      .then((blob) => URL.createObjectURL(tagIconBlob(blob)))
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
  return USE_MOCKS ? publicUrl(`users/${hash}.svg`) : backendImageUrl(hash)
}
