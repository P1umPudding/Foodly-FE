// Fetches a foreign recipe page for the URL import (#358). Until the backend can fetch it (#28) this runs on the device:
// natively through CapacitorHttp, on the web with a plain fetch that most recipe sites block via CORS. That case is
// reported as 'blocked', so the dialog can offer pasting the page source instead. Loaded lazily (foodly.fetchRecipePage).
import { isNative } from '../native/platform'

export type ImportErrorKind = 'invalid' | 'offline' | 'blocked' | 'http'

const MESSAGES: Record<ImportErrorKind, string> = {
  invalid: 'Bitte eine Webadresse mit http:// oder https:// eingeben.',
  offline: 'Keine Internetverbindung.',
  blocked: 'Die Seite erlaubt keinen direkten Abruf aus dem Browser.',
  http: 'Die Seite konnte nicht geladen werden.',
}

// Its own budget: the image download after it gets a fresh 15 s (IMAGE_TIMEOUT_MS).
const PAGE_TIMEOUT_MS = 15_000

export class ImportError extends Error {
  constructor(readonly kind: ImportErrorKind) {
    super(MESSAGES[kind])
    this.name = 'ImportError'
  }
}

export function parseImportUrl(input: string): URL {
  try {
    const url = new URL(input.trim())
    if (url.protocol === 'http:' || url.protocol === 'https:') return url
  } catch {
    // falls through
  }
  throw new ImportError('invalid')
}

// `navigator.onLine` directly: isOffline() from ./offline only reports offline while offline mode is switched on.
export async function fetchRecipePage(input: string, signal?: AbortSignal): Promise<string> {
  const url = parseImportUrl(input).href
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ImportError('offline')

  if (isNative()) {
    // CapacitorHttp can't be cancelled (#451): we stop waiting when the caller aborts (with the caller's reason, as on
    // the web) or after PAGE_TIMEOUT_MS. A host that never answers is a page that couldn't be loaded, so the timeout
    // surfaces as 'http' with its existing message.
    const controller = new AbortController()
    const forward = () => controller.abort(signal?.reason)
    if (signal?.aborted) forward()
    else signal?.addEventListener('abort', forward, { once: true })
    const timer = setTimeout(() => controller.abort(new ImportError('http')), PAGE_TIMEOUT_MS)
    try {
      const { nativeGetText } = await import('../native/http')
      controller.signal.throwIfAborted()
      const response = await abortable(nativeGetText(url, PAGE_TIMEOUT_MS), controller.signal).catch((e: unknown) => {
        if (controller.signal.aborted) throw e
        throw new ImportError('http')
      })
      if (response.status >= 400) throw new ImportError('http')
      return response.data
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', forward)
    }
  }

  let response: Response
  try {
    response = await fetch(url, { signal, credentials: 'omit', redirect: 'follow' })
  } catch (e) {
    if (signal?.aborted) throw e
    // A CORS refusal and a dead host look the same from here (TypeError); pasting the source helps with both.
    throw new ImportError('blocked')
  }
  if (!response.ok) throw new ImportError('http')
  return response.text()
}

// --- Recipe image (#394) ---
// The image named in the page's schema.org block, downloaded on the device like the page itself, then uploaded by the
// caller (foodly.importImage). Natively CapacitorHttp ignores CORS; on the web only image hosts that allow it work.

export type ImageImportErrorKind = 'invalid' | 'offline' | 'timeout' | 'blocked' | 'http' | 'tooLarge' | 'type'

export class ImageImportError extends Error {
  constructor(readonly kind: ImageImportErrorKind) {
    super('Bild konnte nicht übernommen werden.')
    this.name = 'ImageImportError'
  }
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
// Only what the editor's own photo upload accepts: no SVG (script-capable) or formats the app doesn't show elsewhere.
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
type ImageType = (typeof IMAGE_TYPES)[number]
const IMAGE_TIMEOUT_MS = 15_000
// Some S3/CDN hosts serve images untyped (#417); the bytes decide either way.
const UNTYPED = ['', 'application/octet-stream', 'binary/octet-stream']

// Only a hint: a clearly foreign type (text/html, SVG …) is skipped before the body is read; the bytes decide.
function checkHeader(header: string | null | undefined) {
  const type = (header ?? '').split(';')[0].trim().toLowerCase()
  const normalized = type === 'image/jpg' ? 'image/jpeg' : type
  if (!(IMAGE_TYPES as readonly string[]).includes(normalized) && !UNTYPED.includes(normalized)) {
    throw new ImageImportError('type')
  }
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return bytes.length >= offset + signature.length && signature.every((b, i) => bytes[offset + i] === b)
}

export function sniffImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  // RIFF is a container (also WAV, AVI): only the form type at bytes 8–11 makes it WebP.
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp'
  return null
}

// Typed by the signature, never by the header: the upload sends blob.type as its Content-Type (#417).
function typedBlob(bytes: Uint8Array<ArrayBuffer>): Blob {
  const type = sniffImageType(bytes)
  if (!type) throw new ImageImportError('type')
  return new Blob([bytes], { type })
}

function checkLength(header: string | null | undefined) {
  if (header && Number(header) > MAX_IMAGE_BYTES) throw new ImageImportError('tooLarge')
}

// CapacitorHttp can't be cancelled: the race lets the caller stop waiting. The loser's later rejection is swallowed so
// it never surfaces as unhandled.
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  promise.catch(() => {})
  if (signal.aborted) return Promise.reject(signal.reason)
  let onAbort = () => {}
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      onAbort = () => reject(signal.reason)
      signal.addEventListener('abort', onAbort, { once: true })
    }),
  ]).finally(() => signal.removeEventListener('abort', onAbort))
}

function decodeBase64(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function download(url: string, signal: AbortSignal): Promise<Blob> {
  if (isNative()) {
    const { nativeGetImage } = await import('../native/http')
    const response = await abortable(nativeGetImage(url, IMAGE_TIMEOUT_MS), signal).catch((e: unknown) => {
      if (signal.aborted) throw e
      throw new ImageImportError('http')
    })
    if (response.status >= 400) throw new ImageImportError('http')
    checkHeader(response.headers['content-type'])
    checkLength(response.headers['content-length'])
    if (typeof response.data !== 'string') throw new ImageImportError('type')
    if ((response.data.length * 3) / 4 > MAX_IMAGE_BYTES) throw new ImageImportError('tooLarge')
    let bytes: Uint8Array<ArrayBuffer>
    try {
      bytes = decodeBase64(response.data)
    } catch {
      throw new ImageImportError('type')
    }
    return typedBlob(bytes)
  }

  let response: Response
  try {
    response = await fetch(url, { signal, credentials: 'omit', redirect: 'follow' })
  } catch (e) {
    if (signal.aborted) throw e
    throw new ImageImportError('blocked')
  }
  if (!response.ok) throw new ImageImportError('http')
  checkHeader(response.headers.get('content-type'))
  checkLength(response.headers.get('content-length'))
  let body: ArrayBuffer
  try {
    body = await response.arrayBuffer()
  } catch (e) {
    if (signal.aborted) throw e
    throw new ImageImportError('blocked')
  }
  return typedBlob(new Uint8Array(body))
}

// Download only: the upload afterwards isn't cancellable and must not count against these 15 s.
export async function fetchImportImage(input: string, signal: AbortSignal): Promise<Blob> {
  let url: string
  try {
    url = parseImportUrl(input).href
  } catch {
    throw new ImageImportError('invalid')
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ImageImportError('offline')

  const controller = new AbortController()
  const forward = () => controller.abort(signal.reason)
  if (signal.aborted) forward()
  else signal.addEventListener('abort', forward, { once: true })
  const timer = setTimeout(() => controller.abort(new ImageImportError('timeout')), IMAGE_TIMEOUT_MS)
  try {
    const blob = await download(url, controller.signal)
    if (blob.size > MAX_IMAGE_BYTES) throw new ImageImportError('tooLarge')
    return blob
  } catch (e) {
    // Our own timeout surfaces as its reason; a caller's abort keeps the caller's reason.
    if (controller.signal.aborted && !signal.aborted) throw new ImageImportError('timeout')
    throw e
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', forward)
  }
}
