import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nativeGetText = vi.hoisted(() => vi.fn())
const isNative = vi.hoisted(() => vi.fn(() => false))
vi.mock('../native/http', () => ({ nativeGetText }))
vi.mock('../native/platform', () => ({ isNative }))

import { fetchRecipePage, fetchRecipePageDeviceFirst, fetchRecipePageFromServer, ImportError } from './importPage'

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
    [422, 'IMPORT_WRONG_TYPE', 'http'],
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

describe('fetchRecipePageDeviceFirst', () => {
  const recipePage = (name: string) =>
    `<html><script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name })}</script></html>`
  const isServer = (input: unknown) => /\/import\/page$/.test(String(input))
  const fromServer = (html: string) =>
    new Response(JSON.stringify({ url: 'https://example.com/r', html }), {
      headers: { 'Content-Type': 'application/json' },
    })
  // The device fetch (the page's own url) and the backend (POST /import/page) both go through the global fetch.
  const route = (device: () => Promise<Response>, server: () => Promise<Response>) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => (isServer(input) ? server() : device()))
  const serverCalls = (spy: ReturnType<typeof route>) => spy.mock.calls.filter(([input]) => isServer(input)).length
  // A device fetch that never answers settles only through its signal, as a real one does.
  const hangingDevice = () =>
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
      isServer(input)
        ? Promise.resolve(fromServer(recipePage('Vom Server')))
        : new Promise<Response>((_, reject) => {
            const signal = init?.signal
            signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
          }),
    )

  it('imports a recipe the device loaded without asking the server', async () => {
    const spy = route(
      () => Promise.resolve(new Response(recipePage('Vom Gerät'))),
      () => Promise.resolve(fromServer(recipePage('Vom Server'))),
    )
    await expect(fetchRecipePageDeviceFirst('https://example.com/r')).resolves.toBe(recipePage('Vom Gerät'))
    expect(serverCalls(spy)).toBe(0)
  })

  it.each([
    ['blocked', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['http', () => Promise.resolve(new Response('nope', { status: 403 }))],
  ])('asks the server once when the device fetch is %s', async (_, device) => {
    const spy = route(device, () => Promise.resolve(fromServer(recipePage('Vom Server'))))
    await expect(fetchRecipePageDeviceFirst('https://example.com/r')).resolves.toBe(recipePage('Vom Server'))
    expect(serverCalls(spy)).toBe(1)
  })

  it('asks the server once when the device page holds no recipe', async () => {
    const spy = route(
      () => Promise.resolve(new Response('<html>Bitte Cookies akzeptieren</html>')),
      () => Promise.resolve(fromServer(recipePage('Vom Server'))),
    )
    await expect(fetchRecipePageDeviceFirst('https://example.com/r')).resolves.toBe(recipePage('Vom Server'))
    expect(serverCalls(spy)).toBe(1)
  })

  it('asks the server when the native fetch fails', async () => {
    isNative.mockReturnValue(true)
    nativeGetText.mockResolvedValue({ status: 503, data: '' })
    const spy = route(
      () => Promise.reject(new Error('no device fetch natively')),
      () => Promise.resolve(fromServer(recipePage('Vom Server'))),
    )
    await expect(fetchRecipePageDeviceFirst('https://example.com/r')).resolves.toBe(recipePage('Vom Server'))
    expect(serverCalls(spy)).toBe(1)
  })

  it('asks the server when the device fetch hangs for 15 s', async () => {
    vi.useFakeTimers()
    try {
      const spy = hangingDevice()
      const result = fetchRecipePageDeviceFirst('https://example.com/r')
      await vi.advanceTimersByTimeAsync(15_000)
      await expect(result).resolves.toBe(recipePage('Vom Server'))
      expect(serverCalls(spy)).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks the server when the native fetch hangs for 15 s', async () => {
    isNative.mockReturnValue(true)
    nativeGetText.mockReturnValue(new Promise(() => {}))
    vi.useFakeTimers()
    try {
      const spy = hangingDevice()
      const result = fetchRecipePageDeviceFirst('https://example.com/r')
      await vi.advanceTimersByTimeAsync(15_000)
      await expect(result).resolves.toBe(recipePage('Vom Server'))
      expect(serverCalls(spy)).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reports the server error when both attempts fail', async () => {
    const spy = route(
      () => Promise.reject(new TypeError('Failed to fetch')),
      () =>
        Promise.resolve(
          new Response(JSON.stringify({ error: { code: 'IMPORT_FETCH_FAILED', message: 'x' } }), {
            status: 502,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
    )
    expect(await kindOf(fetchRecipePageDeviceFirst('https://example.com/r'))).toBe('unreachable')
    expect(serverCalls(spy)).toBe(1)
  })

  it('hands on the server page when neither has a recipe, for the dialog’s „kein Rezept“', async () => {
    route(
      () => Promise.resolve(new Response('<html>Consent</html>')),
      () => Promise.resolve(fromServer('<html>auch nichts</html>')),
    )
    await expect(fetchRecipePageDeviceFirst('https://example.com/r')).resolves.toBe('<html>auch nichts</html>')
  })

  it('reports a bad address or no network at once, without the server', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    expect(await kindOf(fetchRecipePageDeviceFirst('chefkoch.de/rezept'))).toBe('invalid')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await kindOf(fetchRecipePageDeviceFirst('https://example.com/r'))).toBe('offline')
    expect(spy).not.toHaveBeenCalled()
  })

  it('does not ask the server after the caller aborts the device attempt', async () => {
    const spy = hangingDevice()
    const controller = new AbortController()
    const reason = new Error('cancelled')
    const result = fetchRecipePageDeviceFirst('https://example.com/r', controller.signal)
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1))
    controller.abort(reason)

    await expect(result).rejects.toBe(reason)
    expect(serverCalls(spy)).toBe(0)
  })
})
