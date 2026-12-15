// shrinkImage (#524): photos go up at most 2048 px on the longest edge as JPEG 0.85; everything it can't or shouldn't
// handle goes up unchanged.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shrinkImage } from './shrinkImage'

const MB = 1024 * 1024
const file = (size: number, type = 'image/jpeg') => new Blob([new Uint8Array(size)], { type })

function bitmap(width: number, height: number) {
  return { width, height, close: vi.fn() } as unknown as ImageBitmap
}

// What the canvas was asked to do, and how big the encoded result comes out.
let encoded: { width: number; height: number; type?: string; quality?: number; drawn: unknown[] }[]
let encodedSize: number

class FakeOffscreenCanvas {
  constructor(
    public width: number,
    public height: number,
  ) {}
  private drawn: unknown[] = []
  getContext() {
    return {
      fillRect: vi.fn(),
      drawImage: (...args: unknown[]) => (this.drawn = args),
    }
  }
  convertToBlob(options: { type: string; quality: number }) {
    encoded.push({ width: this.width, height: this.height, ...options, drawn: this.drawn })
    return Promise.resolve(file(encodedSize, options.type))
  }
}

beforeEach(() => {
  encoded = []
  encodedSize = 450 * 1024
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('shrinkImage', () => {
  it('a 4000×3000 photo of 5 MB goes up as a 2048 px wide JPEG 0.85', async () => {
    const picture = bitmap(4000, 3000)
    const decode = vi.fn().mockResolvedValue(picture)
    vi.stubGlobal('createImageBitmap', decode)
    const original = file(5 * MB)

    const result = await shrinkImage(original)

    expect(result).not.toBe(original)
    expect(result.type).toBe('image/jpeg')
    expect(result.size).toBeLessThan(600 * 1024)
    expect(encoded).toEqual([
      { width: 2048, height: 1536, type: 'image/jpeg', quality: 0.85, drawn: [picture, 0, 0, 2048, 1536] },
    ])
    expect(decode).toHaveBeenCalledWith(original, { imageOrientation: 'from-image' })
    expect(picture.close).toHaveBeenCalled()
  })

  it('a portrait photo keeps its orientation: the decoded (rotated) size decides, the long edge becomes 2048', async () => {
    // With imageOrientation 'from-image' the bitmap already comes rotated per EXIF: 3000 wide, 4000 high.
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap(3000, 4000)))

    await shrinkImage(file(5 * MB))

    expect(encoded[0]).toMatchObject({ width: 1536, height: 2048 })
  })

  it('a picture within 2048 px goes up unchanged, never enlarged', async () => {
    const picture = bitmap(2048, 1024)
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(picture))
    const original = file(2 * MB)

    expect(await shrinkImage(original)).toBe(original)
    expect(encoded).toEqual([])
    expect(picture.close).toHaveBeenCalled()
  })

  it('a result as big as the original: the original goes up', async () => {
    const picture = bitmap(4000, 3000)
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(picture))
    const original = file(encodedSize)

    expect(await shrinkImage(original)).toBe(original)
    expect(picture.close).toHaveBeenCalled()
  })

  it('an engine that rejects the orientation option: decoded again without it', async () => {
    const decode = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('imageOrientation'))
      .mockResolvedValue(bitmap(4000, 3000))
    vi.stubGlobal('createImageBitmap', decode)
    const original = file(5 * MB)

    expect(await shrinkImage(original)).not.toBe(original)
    expect(decode).toHaveBeenLastCalledWith(original)
  })

  it('a result bigger than the original: the original goes up', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap(4000, 3000)))
    encodedSize = 500 * 1024
    const original = file(400 * 1024, 'image/png')

    expect(await shrinkImage(original)).toBe(original)
  })

  it.each(['image/gif', 'image/svg+xml'])('%s goes up untouched, without decoding', async (type) => {
    const decode = vi.fn()
    vi.stubGlobal('createImageBitmap', decode)
    const original = file(5 * MB, type)

    expect(await shrinkImage(original)).toBe(original)
    expect(decode).not.toHaveBeenCalled()
  })

  it('a format the browser cannot decode (e.g. HEIC) goes up unchanged', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new DOMException('decode', 'InvalidStateError')))
    const original = file(5 * MB, 'image/heic')

    expect(await shrinkImage(original)).toBe(original)
  })

  it('a failing encoder: the original goes up', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap(4000, 3000)))
    vi.spyOn(FakeOffscreenCanvas.prototype, 'convertToBlob').mockRejectedValue(new Error('out of memory'))
    const original = file(5 * MB)

    expect(await shrinkImage(original)).toBe(original)
  })

  it('without OffscreenCanvas it draws on a <canvas>', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined)
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap(4096, 2048)))
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D)
    const toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((done, type) => done(file(300 * 1024, type)))

    const result = await shrinkImage(file(5 * MB))

    expect(result.size).toBe(300 * 1024)
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85)
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2048, 1024)
  })

  it('a <canvas> that hands back no blob: the original goes up', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined)
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap(4096, 2048)))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(null))
    const original = file(5 * MB)

    expect(await shrinkImage(original)).toBe(original)
  })

  it('without createImageBitmap (old browser) the original goes up', async () => {
    vi.stubGlobal('createImageBitmap', undefined)
    const original = file(5 * MB)

    expect(await shrinkImage(original)).toBe(original)
  })
})
