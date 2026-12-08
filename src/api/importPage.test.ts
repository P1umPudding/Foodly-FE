import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nativeGetText = vi.hoisted(() => vi.fn())
const nativeGetImage = vi.hoisted(() => vi.fn())
const isNative = vi.hoisted(() => vi.fn(() => false))
vi.mock('../native/http', () => ({ nativeGetText, nativeGetImage }))
vi.mock('../native/platform', () => ({ isNative }))

import {
  fetchImportImage,
  fetchRecipePage,
  ImageImportError,
  ImportError,
  MAX_IMAGE_BYTES,
  sniffImageType,
} from './importPage'

const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d)
const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46)
// RIFF, 4 size bytes, WEBP, then the first chunk id.
const WEBP = Uint8Array.of(0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20)
const HTML = new TextEncoder().encode('<!doctype html><html>')
const b64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (c) => String.fromCharCode(c)).join(''))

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

describe('sniffImageType', () => {
  it.each([
    ['PNG', PNG, 'image/png'],
    ['JPEG', JPEG, 'image/jpeg'],
    ['the bare JPEG marker', Uint8Array.of(0xff, 0xd8, 0xff), 'image/jpeg'],
    ['WebP', WEBP, 'image/webp'],
  ])('recognises %s', (_, bytes, type) => {
    expect(sniffImageType(bytes)).toBe(type)
  })

  it.each([
    ['HTML', HTML],
    ['empty data', new Uint8Array(0)],
    ['3 bytes of a PNG', Uint8Array.of(0x89, 0x50, 0x4e)],
    ['a RIFF header cut short', WEBP.slice(0, 11)],
    ['a RIFF file that is no WebP', Uint8Array.of(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45)],
  ])('finds no image type in %s', (_, bytes) => {
    expect(sniffImageType(bytes)).toBeNull()
  })
})

describe('fetchImportImage', () => {
  const url = 'https://img.example.org/a.jpg'
  const imageKind = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (e: unknown) => (e instanceof ImageImportError ? e.kind : String(e)),
    )
  const image = (type: string, headers: Record<string, string> = {}, body: BlobPart = JPEG) =>
    new Response(body as BodyInit, { headers: { 'content-type': type, ...headers } })
  const download = () => fetchImportImage(url, new AbortController().signal)

  it('downloads an allowed image, typed by its signature', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(image('image/JPEG; charset=binary'))

    const blob = await fetchImportImage(url, new AbortController().signal)

    expect(blob.type).toBe('image/jpeg')
    expect(blob.size).toBe(JPEG.length)
    expect(fetchSpy).toHaveBeenCalledWith(url, expect.objectContaining({ credentials: 'omit' }))
  })

  it('accepts the common image/jpg header', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(image('image/jpg'))
    expect((await download()).type).toBe('image/jpeg')
  })

  it.each(['image/svg+xml', 'text/html'])('skips the type %j without reading it', async (type) => {
    const response = image(type)
    const read = vi.spyOn(response, 'arrayBuffer')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(response)
    expect(await imageKind(download())).toBe('type')
    expect(read).not.toHaveBeenCalled()
  })

  it.each(['application/octet-stream', 'binary/octet-stream'])('takes a PNG served as %s', async (type) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(image(type, {}, PNG))
    const blob = await download()
    expect(blob.type).toBe('image/png')
    expect(blob.size).toBe(PNG.length)
  })

  it('takes a WebP served without a type', async () => {
    const response = new Response(WEBP)
    expect(response.headers.get('content-type')).toBeNull()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(response)
    expect((await download()).type).toBe('image/webp')
  })

  it('skips anything that is no image by its bytes, whatever the header says', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(image('image/png', {}, HTML))
    expect(await imageKind(download())).toBe('type')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(image('application/octet-stream', {}, HTML))
    expect(await imageKind(download())).toBe('type')
  })

  it('trusts the bytes over a contradicting header', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(image('image/png', {}, JPEG))
    expect((await download()).type).toBe('image/jpeg')
  })

  it('skips an image announced as over 10 MB without reading it', async () => {
    const response = image('image/png', { 'content-length': String(MAX_IMAGE_BYTES + 1) })
    const read = vi.spyOn(response, 'arrayBuffer')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(response)

    expect(await imageKind(fetchImportImage(url, new AbortController().signal))).toBe('tooLarge')
    expect(read).not.toHaveBeenCalled()
  })

  it('skips an image over 10 MB that came without a length', async () => {
    // A valid signature, so it is the size that fails and not the type.
    const body = new Uint8Array(MAX_IMAGE_BYTES + 1)
    body.set(PNG)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(image('image/png', {}, body))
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

    const native = (headers: Record<string, string>, bytes: Uint8Array) =>
      nativeGetImage.mockResolvedValue({ status: 200, headers, data: b64(bytes) })

    it('decodes the base64 body', async () => {
      native({ 'content-type': 'image/png' }, PNG)

      const blob = await download()

      expect(blob.type).toBe('image/png')
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(PNG)
    })

    it.each([
      ['application/octet-stream', { 'content-type': 'application/octet-stream' }, PNG, 'image/png'],
      ['binary/octet-stream', { 'content-type': 'binary/octet-stream' }, WEBP, 'image/webp'],
      ['no type', {}, JPEG, 'image/jpeg'],
      ['a contradicting type', { 'content-type': 'image/png' }, JPEG, 'image/jpeg'],
    ])('types a body served as %s by its signature', async (_, headers, bytes, type) => {
      native(headers, bytes)
      expect((await download()).type).toBe(type)
    })

    it('skips a body that is no image by its bytes', async () => {
      native({ 'content-type': 'image/png' }, HTML)
      expect(await imageKind(download())).toBe('type')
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
