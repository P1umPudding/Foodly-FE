// The profile picture (#576): the chosen square, 512 × 512, re-encoded as WEBP (JPEG where the canvas can't).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PROFILE_PICTURE_EDGE, renderProfilePicture } from './profilePicture'

const MB = 1024 * 1024
let encoded: { width: number; height: number; type: string; drawn: unknown[] }[]
// Types the fake canvas really encodes; anything else comes back as PNG, like Safari's canvas does for WEBP.
let encodes: Set<string>

class FakeOffscreenCanvas {
  constructor(
    public width: number,
    public height: number,
  ) {}
  private drawn: unknown[] = []
  getContext() {
    return { fillRect: vi.fn(), drawImage: (...args: unknown[]) => (this.drawn = args) }
  }
  convertToBlob({ type }: { type: string }) {
    encoded.push({ width: this.width, height: this.height, type, drawn: this.drawn })
    const actual = encodes.has(type) ? type : 'image/png'
    // About what a 512 px square photo comes to.
    return Promise.resolve(new Blob([new Uint8Array(60 * 1024)], { type: actual }))
  }
}

beforeEach(() => {
  encoded = []
  encodes = new Set(['image/webp', 'image/jpeg'])
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
})
afterEach(() => vi.unstubAllGlobals())

// A 12 MP phone photo of more than 8 MB: too big for the server as it comes.
const photo = { width: 4032, height: 3024, close: vi.fn() } as unknown as ImageBitmap
const original = new Blob([new Uint8Array(9 * MB)], { type: 'image/jpeg' })

it('draws the chosen square into 512 × 512 and encodes it as WEBP, small enough for the 8 MB limit', async () => {
  const result = await renderProfilePicture(photo, { x: 500, y: 0, size: 3024 })
  expect(PROFILE_PICTURE_EDGE).toBe(512)
  expect(encoded).toEqual([
    { width: 512, height: 512, type: 'image/webp', drawn: [photo, 500, 0, 3024, 3024, 0, 0, 512, 512] },
  ])
  expect(result.type).toBe('image/webp')
  expect(original.size).toBeGreaterThan(8 * MB)
  expect(result.size).toBeLessThan(8 * MB)
})

it('falls back to JPEG where the canvas cannot encode WEBP', async () => {
  encodes.delete('image/webp')
  const result = await renderProfilePicture(photo, { x: 0, y: 0, size: 3024 })
  expect(result.type).toBe('image/jpeg')
  expect(encoded.map((e) => [e.type, e.width, e.height])).toEqual([
    ['image/webp', 512, 512],
    ['image/jpeg', 512, 512],
  ])
})

it('fails when neither format can be encoded', async () => {
  encodes.clear()
  await expect(renderProfilePicture(photo, { x: 0, y: 0, size: 3024 })).rejects.toThrow()
})
