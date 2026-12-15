// Fetches a foreign recipe page for the URL import (#358). Both modes first fetch on the device: natively through
// CapacitorHttp, on the web with a plain fetch that most recipe sites block via CORS. REST mode falls back to the backend
// (POST /import/page, #478) when that fails or the page holds no schema.org/Recipe (consent or bot wall, #508); mock mode
// stops at the device. A browser refusal is reported as 'blocked', a page the server couldn't fetch as 'unreachable';
// for both the dialog offers pasting the page source instead. Loaded lazily (foodly.fetchRecipePage).
import { extractRecipe } from '../import/jsonLd'
import { isNative } from '../native/platform'
import { ApiError, NetworkError } from './http'
import { rest } from './rest'

export type ImportErrorKind = 'invalid' | 'offline' | 'blocked' | 'unreachable' | 'http'

const MESSAGES: Record<ImportErrorKind, string> = {
  invalid: 'Bitte eine Webadresse mit http:// oder https:// eingeben.',
  offline: 'Keine Internetverbindung.',
  blocked: 'Die Seite erlaubt keinen direkten Abruf aus dem Browser.',
  unreachable: 'Die Seite konnte nicht geladen werden.',
  http: 'Die Seite konnte nicht geladen werden.',
}

// The backend's error codes (POST /import/page). A private address, an oversized or a non-HTML page can't be helped by
// pasting; a page the server couldn't reach may still open in the user's browser.
const SERVER_ERRORS: Record<string, ImportErrorKind> = {
  IMPORT_URL_INVALID: 'invalid',
  IMPORT_BLOCKED: 'http',
  IMPORT_TOO_LARGE: 'http',
  IMPORT_FETCH_FAILED: 'unreachable',
  IMPORT_WRONG_TYPE: 'http',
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

// Both fetchers check `navigator.onLine` directly: isOffline() from ./offline only reports offline while offline mode is
// switched on.
export async function fetchRecipePageFromServer(input: string, signal?: AbortSignal): Promise<string> {
  const url = parseImportUrl(input).href
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ImportError('offline')
  try {
    const request = rest.post<{ url: string; html: string }>('/import/page', { url })
    const page = signal ? await abortable(request, signal) : await request
    return page.html
  } catch (e) {
    if (signal?.aborted) throw e
    if (e instanceof NetworkError) throw new ImportError('offline')
    if (e instanceof ApiError) throw new ImportError(SERVER_ERRORS[e.code ?? ''] ?? 'http')
    throw e
  }
}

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

// REST mode (#508): the server only gets the address when the device couldn't load a recipe, so one that loads on the
// device never reaches it. Errors of the device attempt stay internal; the dialog sees the server's. A bad address or no
// network can't be helped by the server and is reported at once. The device attempt gets PAGE_TIMEOUT_MS on the web too:
// a host that never answers must not hold up the fallback.
export async function fetchRecipePageDeviceFirst(input: string, signal?: AbortSignal): Promise<string> {
  const device = new AbortController()
  const forward = () => device.abort(signal?.reason)
  if (signal?.aborted) forward()
  else signal?.addEventListener('abort', forward, { once: true })
  const timer = setTimeout(() => device.abort(new ImportError('http')), PAGE_TIMEOUT_MS)
  try {
    const html = await fetchRecipePage(input, device.signal)
    if (containsRecipe(html)) return html
  } catch (e) {
    if (signal?.aborted) throw e
    if (e instanceof ImportError && (e.kind === 'invalid' || e.kind === 'offline')) throw e
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', forward)
  }
  signal?.throwIfAborted()
  return fetchRecipePageFromServer(input, signal)
}

function containsRecipe(html: string): boolean {
  try {
    extractRecipe(html)
    return true
  } catch {
    return false
  }
}

// CapacitorHttp and the REST request can't be cancelled: the race lets the caller stop waiting. The loser's later rejection is swallowed so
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
