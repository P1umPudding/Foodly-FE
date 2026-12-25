// A decodable photo for the crop dialog (#867): jsdom has neither createImageBitmap nor a canvas.
import { vi } from 'vitest'

export type Cut = { width: number; height: number; drawn: unknown[] }

export function stubPhotos(size: { width: number; height: number } | null, { failing = false } = {}) {
  const cuts: Cut[] = []
  const bitmap = size && ({ ...size, close: vi.fn() } as unknown as ImageBitmap)
  const decode = vi.fn(() => (bitmap ? Promise.resolve(bitmap) : Promise.reject(new Error('not decodable'))))
  vi.stubGlobal('createImageBitmap', decode)
  // `hold`: the encoding waits for it.
  const state: { failing: boolean; hold?: Promise<void> } = { failing }
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      drawn: unknown[] = []
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { fillRect: () => {}, drawImage: (_: unknown, ...args: unknown[]) => (this.drawn = args) }
      }
      async convertToBlob({ type }: { type: string }) {
        await state.hold
        if (state.failing) throw new Error('encoding failed')
        cuts.push({ width: this.width, height: this.height, drawn: this.drawn })
        return new Blob(['cut'], { type })
      }
    },
  )
  URL.createObjectURL = vi.fn(() => 'blob:photo')
  URL.revokeObjectURL = vi.fn()
  return { cuts, bitmap, decode, state }
}
