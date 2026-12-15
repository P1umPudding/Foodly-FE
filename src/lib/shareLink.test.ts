const native = vi.hoisted(() => ({ isNative: vi.fn(() => false) }))
const shareNative = vi.hoisted(() => vi.fn<(options: { url: string; title?: string }) => Promise<void>>())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('../native/platform', () => native)
vi.mock('../native/share', () => ({ shareNative }))
vi.mock('@postxl/ui-components', () => ({ toast }))

import { appUrl, recipeLink, shareLink } from './shareLink'

const URL_5 = 'https://foodly.kolja-kempe.com/recipes/5'
const writeText = vi.fn<(text: string) => Promise<void>>()
const share = vi.fn<(data: ShareData) => Promise<void>>()

function setPointer(coarse: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) => ({ matches: coarse && query === '(pointer: coarse)', media: query }) as MediaQueryList,
  )
}

beforeEach(() => {
  native.isNative.mockReturnValue(false)
  shareNative.mockReset().mockResolvedValue(undefined)
  toast.success.mockReset()
  toast.error.mockReset()
  writeText.mockReset().mockResolvedValue(undefined)
  share.mockReset().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText }, share })
  setPointer(false)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('appUrl / recipeLink', () => {
  it('uses VITE_APP_URL, also in the native app', () => {
    vi.stubEnv('VITE_APP_URL', 'https://foodly.kolja-kempe.com/')
    native.isNative.mockReturnValue(true)
    expect(recipeLink(5)).toBe(URL_5)
  })

  it('keeps a path in VITE_APP_URL', () => {
    expect(appUrl('https://example.com/foodly/')).toBe('https://example.com/foodly')
  })

  it('falls back to the page origin on the web, without any path', () => {
    expect(appUrl(undefined)).toBe(window.location.origin)
    expect(appUrl('/relative')).toBe(window.location.origin)
  })

  it('has no link natively without VITE_APP_URL', () => {
    native.isNative.mockReturnValue(true)
    expect(appUrl(undefined)).toBeNull()
    expect(appUrl('capacitor://localhost')).toBeNull()
  })
})

describe('shareLink', () => {
  it('copies on the desktop, even where navigator.share exists', async () => {
    await shareLink({ url: URL_5, title: 'Pasta' })
    expect(share).not.toHaveBeenCalled()
    expect(writeText).toHaveBeenCalledWith(URL_5)
    expect(toast.success).toHaveBeenCalledWith('Link kopiert')
  })

  it('opens the share sheet in a phone browser', async () => {
    setPointer(true)
    await shareLink({ url: URL_5, title: 'Pasta' })
    expect(share).toHaveBeenCalledWith({ url: URL_5, title: 'Pasta' })
    expect(writeText).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('copies on a touch device without navigator.share', async () => {
    setPointer(true)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText }, share: undefined })
    await shareLink({ url: URL_5 })
    expect(writeText).toHaveBeenCalledWith(URL_5)
  })

  it('says nothing when the user cancels the sheet', async () => {
    setPointer(true)
    share.mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'))
    await shareLink({ url: URL_5 })
    expect(writeText).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('copies when the sheet fails for another reason', async () => {
    setPointer(true)
    share.mockRejectedValueOnce(new DOMException('no activation', 'NotAllowedError'))
    await shareLink({ url: URL_5 })
    expect(writeText).toHaveBeenCalledWith(URL_5)
    expect(toast.success).toHaveBeenCalledWith('Link kopiert')
  })

  it('shows the link when copying fails', async () => {
    writeText.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
    await shareLink({ url: URL_5 })
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(
      'Link konnte nicht kopiert werden',
      expect.objectContaining({ description: URL_5 }),
    )
  })

  it('shows the link without any clipboard', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined, share: undefined })
    await shareLink({ url: URL_5 })
    expect(toast.error).toHaveBeenCalledWith(
      'Link konnte nicht kopiert werden',
      expect.objectContaining({ description: URL_5 }),
    )
  })

  it('uses the native share sheet in the app', async () => {
    native.isNative.mockReturnValue(true)
    await shareLink({ url: URL_5, title: 'Pasta' })
    expect(shareNative).toHaveBeenCalledWith({ url: URL_5, title: 'Pasta' })
    expect(share).not.toHaveBeenCalled()
    expect(writeText).not.toHaveBeenCalled()
  })
})
