import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nativeGetText = vi.hoisted(() => vi.fn())
const nativeGetImage = vi.hoisted(() => vi.fn())
const isNative = vi.hoisted(() => vi.fn(() => false))
vi.mock('../native/http', () => ({ nativeGetText, nativeGetImage }))
vi.mock('../native/platform', () => ({ isNative }))

import { fetchImportImage, fetchRecipePage, ImageImportError, ImportError, MAX_IMAGE_BYTES } from './importPage'

const kindOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'resolved',
    (e: unknown) => (e instanceof ImportError ? e.kind : String(e)),
  )

beforeEach(() => {
  isNative.mockReturnValue(false)
  nativeGetText.mockReset()
  nativeGetImage.mockReset()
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
    expect(nativeGetText).toHaveBeenCalledWith('https://example.com/r')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('reports a native HTTP error status', async () => {
    isNative.mockReturnValue(true)
    nativeGetText.mockResolvedValue({ status: 500, data: '' })
    expect(await kindOf(fetchRecipePage('https://example.com/r'))).toBe('http')
  })
})

describe('fetchImportImage', () => {
  const url = 'https://img.example.org/a.jpg'
  const imageKind = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (e: unknown) => (e instanceof ImageImportError ? e.kind : String(e)),
    )
  const image = (type: string, headers: Record<string, string> = {}, body: BlobPart = 'jpegbytes') =>
    new Response(body as BodyInit, { headers: { 'content-type': type, ...headers } })

  it('downloads an allowed image, typed by its header', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(image('image/JPEG; charset=binary'))

    const blob = await fetchImportImage(url, new AbortController().signal)

    expect(blob.type).toBe('image/jpeg')
    expect(blob.size).toBe(9)
    expect(fetchSpy).toHaveBeenCalledWith(url, expect.objectContaining({ credentials: 'omit' }))
  })

  it('takes the common image/jpg as jpeg', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(image('image/jpg'))
    expect((await fetchImportImage(url, new AbortController().signal)).type).toBe('image/jpeg')
  })

  it.each(['image/svg+xml', 'text/html', 'application/octet-stream', ''])('skips the type %j', async (type) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(image(type))
    expect(await imageKind(fetchImportImage(url, new AbortController().signal))).toBe('type')
  })

  it('skips an image announced as over 10 MB without reading it', async () => {
    const response = image('image/png', { 'content-length': String(MAX_IMAGE_BYTES + 1) })
    const read = vi.spyOn(response, 'arrayBuffer')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(response)

    expect(await imageKind(fetchImportImage(url, new AbortController().signal))).toBe('tooLarge')
    expect(read).not.toHaveBeenCalled()
  })

  it('skips an image over 10 MB that came without a length', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(image('image/png', {}, new Uint8Array(MAX_IMAGE_BYTES + 1)))
    expect(await imageKind(fetchImportImage(url, new AbortController().signal))).toBe('tooLarge')
  })

  it('reports a refused fetch and a failed status', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await imageKind(fetchImportImage(url, new AbortController().signal))).toBe('blocked')
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 404 }))
    expect(await imageKind(fetchImportImage(url, new AbortController().signal))).toBe('http')
  })

  it('rejects a non-http address', async () => {
    expect(await imageKind(fetchImportImage('data:image/png;base64,xx', new AbortController().signal))).toBe('invalid')
  })

  // A fetch that only ends when its signal aborts, like a hanging image host.
  const hangingFetch = () =>
    vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(
        (_, init) =>
          new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))),
      )

  it('gives up on a hanging web download after 15 s', async () => {
    vi.useFakeTimers()
    try {
      hangingFetch()
      const result = imageKind(fetchImportImage(url, new AbortController().signal))
      await vi.advanceTimersByTimeAsync(15_000)
      expect(await result).toBe('timeout')
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps an abort by the caller apart from the timeout on the web', async () => {
    hangingFetch()
    const controller = new AbortController()
    const result = fetchImportImage(url, controller.signal)
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  })

  describe('natively', () => {
    beforeEach(() => isNative.mockReturnValue(true))

    it('decodes the base64 body', async () => {
      nativeGetImage.mockResolvedValue({ status: 200, headers: { 'content-type': 'image/png' }, data: btoa('png') })

      const blob = await fetchImportImage(url, new AbortController().signal)

      expect(blob.type).toBe('image/png')
      expect(await blob.text()).toBe('png')
    })

    it('skips a body that is not base64 image data', async () => {
      nativeGetImage.mockResolvedValue({ status: 200, headers: { 'content-type': 'image/png' }, data: { a: 1 } })
      expect(await imageKind(fetchImportImage(url, new AbortController().signal))).toBe('type')
      nativeGetImage.mockResolvedValue({ status: 200, headers: { 'content-type': 'text/html' }, data: 'PGh0bWw+' })
      expect(await imageKind(fetchImportImage(url, new AbortController().signal))).toBe('type')
      nativeGetImage.mockResolvedValue({ status: 200, headers: { 'content-type': 'image/png' }, data: '%%%' })
      expect(await imageKind(fetchImportImage(url, new AbortController().signal))).toBe('type')
    })

    it('gives up after 15 s, and a late failure of the native call stays quiet', async () => {
      vi.useFakeTimers()
      try {
        let fail: (e: Error) => void = () => {}
        nativeGetImage.mockReturnValue(new Promise((_, reject) => (fail = reject)))

        const result = imageKind(fetchImportImage(url, new AbortController().signal))
        await vi.advanceTimersByTimeAsync(15_000)

        expect(await result).toBe('timeout')
        fail(new Error('late'))
        await vi.advanceTimersByTimeAsync(0)
      } finally {
        vi.useRealTimers()
      }
    })

    it('stops waiting when the caller aborts', async () => {
      nativeGetImage.mockReturnValue(new Promise(() => {}))
      const controller = new AbortController()

      const result = fetchImportImage(url, controller.signal)
      controller.abort()

      await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    })
  })
})
