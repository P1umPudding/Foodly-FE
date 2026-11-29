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
    const { nativeGetText } = await import('../native/http')
    const response = await nativeGetText(url).catch(() => {
      throw new ImportError('http')
    })
    // CapacitorHttp can't be aborted; a cancelled import just drops its result.
    signal?.throwIfAborted()
    if (response.status >= 400) throw new ImportError('http')
    return response.data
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
