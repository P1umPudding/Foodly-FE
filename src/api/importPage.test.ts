import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nativeGetText = vi.hoisted(() => vi.fn())
const isNative = vi.hoisted(() => vi.fn(() => false))
vi.mock('../native/http', () => ({ nativeGetText }))
vi.mock('../native/platform', () => ({ isNative }))

import { fetchRecipePage, fetchRecipePageFromServer, ImportError } from './importPage'

const kindOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'resolved',
    (e: unknown) => (e instanceof ImportError ? e.kind : String(e)),
  )

beforeEach(() => {
  isNative.mockReturnValue(false)
  nativeGetText.mockReset()
})

afterEach(() => vi.restoreAllMocks())

describe('fetchRecipePage', () => {
  it.each(['', 'chefkoch.de/rezept', 'ftp://example.com/x', 'javascript:alert(1)'])(
    'rejects %j as invalid',
    async (url) => {
      expect(await kindOf(fetchRecipePage(url))).toBe('invalid')
    },
  )

  it('reports offline before trying', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    expect(await kindOf(fetchRecipePage('https://example.com/r'))).toBe('offline')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('returns the page text on the web, without cookies', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>ok</html>'))
    await expect(fetchRecipePage(' https://example.com/r ')).resolves.toBe('<html>ok</html>')
    expect(fetchSpy).toHaveBeenCalledWith('https://example.com/r', expect.objectContaining({ credentials: 'omit' }))
  })

  it('reports a CORS refusal as blocked', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await kindOf(fetchRecipePage('https://example.com/r'))).toBe('blocked')
  })

  it('reports an HTTP error status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status: 404 }))
    expect(await kindOf(fetchRecipePage('https://example.com/r'))).toBe('http')
  })

  it('uses CapacitorHttp in the native app', async () => {
    isNative.mockReturnValue(true)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    nativeGetText.mockResolvedValue({ status: 200, data: '<html>nativ</html>' })
    await expect(fetchRecipePage('https://example.com/r')).resolves.toBe('<html>nativ</html>')
    expect(nativeGetText).toHaveBeenCalledWith('https://example.com/r', 15000)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('reports a native HTTP error status', async () => {
    isNative.mockReturnValue(true)
    nativeGetText.mockResolvedValue({ status: 500, data: '' })
    expect(await kindOf(fetchRecipePage('https://example.com/r'))).toBe('http')
  })

  it('reports a failed native call as http', async () => {
    isNative.mockReturnValue(true)
    nativeGetText.mockRejectedValue(new Error('bridge'))
    expect(await kindOf(fetchRecipePage('https://example.com/r'))).toBe('http')
  })

  it('gives up natively after 15 s, and a late failure of the native call stays quiet', async () => {
    isNative.mockReturnValue(true)
    vi.useFakeTimers()
    try {
      let fail: (e: Error) => void = () => {}
      nativeGetText.mockReturnValue(new Promise((_, reject) => (fail = reject)))

      const result = kindOf(fetchRecipePage('https://example.com/r'))
      await vi.advanceTimersByTimeAsync(15_000)

      expect(await result).toBe('http')
      fail(new Error('late'))
      await vi.advanceTimersByTimeAsync(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops waiting natively as soon as the caller aborts', async () => {
    isNative.mockReturnValue(true)
    nativeGetText.mockReturnValue(new Promise(() => {}))
    const controller = new AbortController()
    const reason = new Error('cancelled')

    const result = fetchRecipePage('https://example.com/r', controller.signal)
    await vi.waitFor(() => expect(nativeGetText).toHaveBeenCalled())
    controller.abort(reason)

    await expect(result).rejects.toBe(reason)
  })

  it('does not start the native call when already aborted', async () => {
    isNative.mockReturnValue(true)
    const controller = new AbortController()
    const reason = new Error('cancelled')
    controller.abort(reason)

    await expect(fetchRecipePage('https://example.com/r', controller.signal)).rejects.toBe(reason)
    expect(nativeGetText).not.toHaveBeenCalled()
  })
})

describe('fetchRecipePageFromServer', () => {
  const answer = (status: number, body: unknown) =>
    vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
      )
  const failure = (status: number, code: string) => answer(status, { error: { code, message: code } })

  it('asks the backend for the page and returns its html, natively too', async () => {
    isNative.mockReturnValue(true)
    const fetchSpy = answer(200, { url: 'https://example.com/r/', html: '<html>vom Server</html>' })
    await expect(fetchRecipePageFromServer(' https://example.com/r ')).resolves.toBe('<html>vom Server</html>')
    const [path, init] = fetchSpy.mock.calls[0]
    expect(String(path)).toMatch(/\/import\/page$/)
    expect(init).toMatchObject({ method: 'POST', body: JSON.stringify({ url: 'https://example.com/r' }) })
    expect(nativeGetText).not.toHaveBeenCalled()
  })

  it.each([
    [422, 'IMPORT_URL_INVALID', 'invalid'],
    [422, 'IMPORT_BLOCKED', 'http'],
    [413, 'IMPORT_TOO_LARGE', 'http'],
    [502, 'IMPORT_FETCH_FAILED', 'unreachable'],
    [422, 'IMPORT_WRONG_TYPE', 'unreachable'],
    [500, 'INTERNAL_SERVER_ERROR', 'http'],
  ])('maps %i %s to %s', async (status, code, kind) => {
    failure(status, code)
    expect(await kindOf(fetchRecipePageFromServer('https://example.com/r'))).toBe(kind)
  })

  it('shows the blocked page as „Die Seite konnte nicht geladen werden.“', async () => {
    failure(422, 'IMPORT_BLOCKED')
    await expect(fetchRecipePageFromServer('http://10.0.0.1/')).rejects.toThrow(
      'Die Seite konnte nicht geladen werden.',
    )
  })

  it('reports a network failure as offline and checks the address first', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await kindOf(fetchRecipePageFromServer('https://example.com/r'))).toBe('offline')
    expect(await kindOf(fetchRecipePageFromServer('ftp://example.com/r'))).toBe('invalid')
  })
})
