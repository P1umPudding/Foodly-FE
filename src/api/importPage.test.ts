import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nativeGetText = vi.hoisted(() => vi.fn())
const isNative = vi.hoisted(() => vi.fn(() => false))
vi.mock('../native/http', () => ({ nativeGetText }))
vi.mock('../native/platform', () => ({ isNative }))

import { fetchRecipePage, ImportError } from './importPage'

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
    expect(nativeGetText).toHaveBeenCalledWith('https://example.com/r')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('reports a native HTTP error status', async () => {
    isNative.mockReturnValue(true)
    nativeGetText.mockResolvedValue({ status: 500, data: '' })
    expect(await kindOf(fetchRecipePage('https://example.com/r'))).toBe('http')
  })
})
