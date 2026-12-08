// Shared by rest.ts and auth.ts, so the REST client (which needs the session) and the session (which
// sends /auth/*) don't import each other.

const BASE = import.meta.env.VITE_API_URL ?? '/api/v1'

export const apiUrl = (path: string) => `${BASE}${path}`

// Keeps the status and the backend's error code, so the sign-in pages can tell 401, 409, 422 and 429
// apart without matching on the (English, non-contractual) message.
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    // false when the message is only the "HTTP <status>" fallback
    readonly fromBody = false,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

// fetch itself rejected (no network, DNS, CORS): the only failure the offline cache answers for.
export class NetworkError extends Error {
  constructor(readonly reason: unknown) {
    super('Keine Verbindung zum Server')
    this.name = 'NetworkError'
  }
}

export const NETWORK_ERROR_TEXT = 'Keine Verbindung zum Server. Bitte später erneut versuchen.'
export const SERVER_ERROR_TEXT = 'Der Server hat einen Fehler gemeldet. Bitte später erneut versuchen.'

// "HTTP 500" is apiError's fallback when the body carried no message. A failed token refresh rethrows it as a plain
// Error (auth.ts), so this goes by the text, not by ApiError.fromBody.
export const isBareHttpStatus = (e: unknown): boolean => e instanceof Error && /^HTTP \d{3}$/.test(e.message)

// A caught value as text for the user, or undefined when it carries none. Transport errors get a fixed German
// text; anything else (a backend message, mock and socket errors) keeps its own.
export function userErrorText(e: unknown): string | undefined {
  if (e instanceof NetworkError) return NETWORK_ERROR_TEXT
  if (isBareHttpStatus(e)) return SERVER_ERROR_TEXT
  if (e instanceof Error && e.message.trim() !== '') return e.message
  if (typeof e === 'string' && e.trim() !== '') return e
  return undefined
}

export async function apiError(res: Response): Promise<ApiError> {
  try {
    const parsed = (await res.json()) as { error?: { code?: string; message?: string } }
    if (parsed?.error?.message) return new ApiError(parsed.error.message, res.status, parsed.error.code, true)
  } catch {
    // non-JSON error body — fall back to the status
  }
  return new ApiError(`HTTP ${res.status}`, res.status)
}

export async function errorMessage(res: Response): Promise<string> {
  return (await apiError(res)).message
}
