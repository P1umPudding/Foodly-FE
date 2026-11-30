import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const jsQR = vi.fn()
vi.mock('jsqr', () => ({ default: jsQR }))

import { decodeQr, decodeQrFile, firstLink, linkFromQr, resetQrForTests } from './qr'

describe('linkFromQr', () => {
  it('takes a web address, trimmed', () => {
    expect(linkFromQr('  https://www.example.org/rezept?id=1 \n')).toBe('https://www.example.org/rezept?id=1')
    expect(linkFromQr('HTTP://example.org')).toBe('HTTP://example.org')
  })

  it('anything else is no link', () => {
    expect(linkFromQr('WIFI:S:Küche;T:WPA;P:geheim;;')).toBeNull()
    expect(linkFromQr('otpauth://totp/x?secret=y')).toBeNull()
    expect(linkFromQr('Linsensuppe')).toBeNull()
    expect(linkFromQr('https://example.org/a b')).toBeNull()
    expect(linkFromQr('')).toBeNull()
  })

  it('a picture with several codes: the first link counts', () => {
    expect(firstLink(['WIFI:S:x;;', 'https://a.example', 'https://b.example'])).toBe('https://a.example')
    expect(firstLink(['WIFI:S:x;;'])).toBeNull()
  })
})

const bitmap = (width: number, height: number) =>
  ({ width, height, close: vi.fn() }) as unknown as ImageBitmap & { close: ReturnType<typeof vi.fn> }

describe('decodeQr', () => {
  beforeEach(() => resetQrForTests())
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    jsQR.mockReset()
  })

  it('uses the browser detector when it reads QR codes', async () => {
    const detect = vi.fn().mockResolvedValue([{ rawValue: 'https://example.org' }, { rawValue: 'WIFI:;;' }])
    const created: unknown[] = []
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        static getSupportedFormats = () => Promise.resolve(['ean_13', 'qr_code'])
        detect = detect
        constructor(options: unknown) {
          created.push(options)
        }
      },
    )
    const source = bitmap(10, 10)

    expect(await decodeQr(source)).toEqual(['https://example.org', 'WIFI:;;'])
    expect(await decodeQr(source)).toHaveLength(2)
    expect(detect).toHaveBeenCalledWith(source)
    expect(created).toEqual([{ formats: ['qr_code'] }]) // one detector per page load
    expect(jsQR).not.toHaveBeenCalled()
  })

  it('a picture without a code: the browser detector reads it once', async () => {
    const detect = vi.fn().mockResolvedValue([])
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        static getSupportedFormats = () => Promise.resolve(['qr_code'])
        detect = detect
      },
    )
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap(4000, 3000)))

    expect(await decodeQrFile(new Blob(['x']))).toEqual([])
    expect(detect).toHaveBeenCalledTimes(1)
  })

  describe('jsQR', () => {
    let drawImage: ReturnType<typeof vi.fn>
    beforeEach(() => {
      drawImage = vi.fn()
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
        () =>
          ({
            drawImage,
            getImageData: (_x: number, _y: number, w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            }),
          }) as unknown as CanvasRenderingContext2D,
      )
    })

    it('without a detector, scaled down to the longest side', async () => {
      jsQR.mockReturnValue({ data: 'https://example.org' })
      expect(await decodeQr(bitmap(4000, 2000))).toEqual(['https://example.org'])
      expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1000, 500)
      expect(jsQR).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), 1000, 500, { inversionAttempts: 'attemptBoth' })
    })

    it('a detector without QR support counts as none', async () => {
      vi.stubGlobal(
        'BarcodeDetector',
        class {
          static getSupportedFormats = () => Promise.resolve(['ean_13'])
        },
      )
      jsQR.mockReturnValue(null)
      expect(await decodeQr(bitmap(100, 100), { live: true })).toEqual([])
      expect(jsQR).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), 100, 100, { inversionAttempts: 'dontInvert' })
    })

    it('a picture: nearly whole first, then smaller', async () => {
      const picture = bitmap(4000, 3000)
      vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(picture))
      jsQR.mockReturnValueOnce(null).mockReturnValueOnce({ data: 'https://example.org' })

      expect(await decodeQrFile(new Blob(['x']))).toEqual(['https://example.org'])
      expect(jsQR.mock.calls.map((c) => [c[1], c[2]])).toEqual([
        [2000, 1500],
        [1000, 750],
      ])
      expect(picture.close).toHaveBeenCalled()
    })
  })
})
