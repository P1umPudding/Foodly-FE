// REST transport to the backend. Same-origin in dev (Vite proxy); base URL from
// VITE_API_URL. The bearer comes from the session (auth.ts); a 401 triggers one
// refresh and one retry.
// Mirrors SocketClient.request's contract: resolves the parsed body, throws Error
// on failure (an ApiError with the status, which the offline queue needs to tell conflicts from outages), so
// useRequest/useRecipeSearch error handling is transport-agnostic.

import { currentAccessToken, expireIfCurrent, refreshAfterUnauthorized, session, tokenForRequest } from './auth'
import { apiError, apiUrl, NetworkError } from './http'
import type { PaginatedResponse } from './protocol'

export { apiUrl }

type SendInit = { method?: string; headers?: Record<string, string>; signal?: AbortSignal; body?: BodyInit }

const withBearer = (init: SendInit, token: string | null): RequestInit =>
  token === null ? init : { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } }

const fetchOrNetworkError = (input: string, init: RequestInit) =>
  fetch(input, init).catch((e: unknown) => {
    throw new NetworkError(e)
  })

// The one path for all request kinds. /auth/* never refreshes or retries, so a rejected refresh can't loop.
async function send(path: string, init: SendInit): Promise<Response> {
  if (path.startsWith('/auth/')) return fetch(apiUrl(path), init)
  const sentFor = session()?.userId
  const known = currentAccessToken()
  const { token, refreshError } =
    known !== undefined ? { token: known, refreshError: undefined } : await tokenForRequest()
  const res = await fetchOrNetworkError(apiUrl(path), withBearer(init, token))
  if (res.status !== 401 || token === null || sentFor === undefined) return res

  const fresh = await refreshAfterUnauthorized(token, sentFor, refreshError)
  if (fresh === null) return res
  const retried = await fetchOrNetworkError(apiUrl(path), withBearer(init, fresh))
  // A fresh token that still gets 401 means the session is gone server-side.
  if (retried.status === 401) expireIfCurrent(fresh)
  return retried
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await send(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  })

  if (!res.ok) throw await apiError(res)

  // DELETE bodies are never parsed: whether the backend answers 204 or an empty 200
  // is unconfirmed, and a parse error would report a delete that already happened as failed.
  if (res.status === 204 || method === 'DELETE') return undefined as T
  return (await res.json()) as T
}

// A DELETE whose answer is documented to hold what is left (a shopping list without one recipe, #888).
async function requestDeleteAnswer<T>(path: string): Promise<T> {
  const res = await send(path, { method: 'DELETE', headers: {} })
  if (!res.ok) throw await apiError(res)
  return (await res.json()) as T
}

export type Tagged<T> = { value: T; etag: string | null }

// Conditional GET: null when the server still has the version named by `etag` (304), which `request` would report as
// an error. The validation is ours, not the HTTP cache's: that one isn't reliable for bearer requests in a WebView.
async function requestTagged<T>(path: string, etag?: string, signal?: AbortSignal): Promise<Tagged<T> | null> {
  const res = await send(path, { headers: etag === undefined ? {} : { 'If-None-Match': etag }, signal })
  if (res.status === 304 && etag !== undefined) return null
  if (!res.ok) throw await apiError(res)
  return { value: (await res.json()) as T, etag: res.headers.get('ETag') }
}

// The backend reads POST /images and PUT /users/me/profile-picture as a raw binary body, not JSON — request()
// always sets Content-Type: application/json when a body is present, so this
// can't reuse it.
async function requestBinary<T>(method: 'POST' | 'PUT', path: string, blob: Blob): Promise<T> {
  const res = await send(path, { method, headers: { 'Content-Type': blob.type }, body: blob })
  if (!res.ok) throw await apiError(res)
  return (await res.json()) as T
}

// Binary GETs (tag icons): the routes need the bearer, which an <img src> can't send.
async function requestBlob(path: string): Promise<Blob> {
  const res = await send(path, {})
  if (!res.ok) throw await apiError(res)
  return res.blob()
}

// The public routes (#516): no bearer and no refresh, so a link reads the same signed in or out and a broken session
// can't get in its way.
async function requestPublic<T>(path: string): Promise<T> {
  const res = await fetchOrNetworkError(apiUrl(path), {})
  if (!res.ok) throw await apiError(res)
  return (await res.json()) as T
}

export const rest = {
  get: <T>(path: string) => request<T>('GET', path),
  getIfChanged: <T>(path: string, etag: string, signal?: AbortSignal) =>
    requestTagged<T>(path, etag, signal).then((answer) => answer && answer.value),
  // The body with its ETag; null on 304, which only a request with `etag` gets.
  getTagged: <T>(path: string, etag?: string) => requestTagged<T>(path, etag),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  del: (path: string) => request<void>('DELETE', path),
  delAnswer: <T>(path: string) => requestDeleteAnswer<T>(path),
  patch: <T>(path: string, body: unknown, signal?: AbortSignal) => request<T>('PATCH', path, body, signal),
  postBinary: <T>(path: string, blob: Blob) => requestBinary<T>('POST', path, blob),
  putBinary: <T>(path: string, blob: Blob) => requestBinary<T>('PUT', path, blob),
  getBlob: (path: string) => requestBlob(path),
  getPublic: <T>(path: string) => requestPublic<T>(path),
}

// Drain a cursor-paginated endpoint into a single list. The backend sets
// `cursor` to the next page number (as a string) while more pages remain and
// `null` on the last page, so the loop terminates. Used for reads whose callers
// want the whole collection (e.g. categories) rather than one page at a time.
export async function collectPages<T>(fetchPage: (page: number) => Promise<PaginatedResponse<T>>): Promise<T[]> {
  const all: T[] = []
  let page = 1
  for (;;) {
    const res = await fetchPage(page)
    all.push(...res.data)
    if (!res.cursor) break
    page = Number(res.cursor)
  }
  return all
}
