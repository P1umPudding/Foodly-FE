// The free cut of a recipe photo (#867), taken from the full resolution. The upload then shrinks it like any photo
// (shrinkImage.ts).
import { encode } from './shrinkImage'

export { decode as decodePhoto } from './shrinkImage'

// In bitmap pixels.
export type PhotoCrop = { x: number; y: number; width: number; height: number }

// Safari silently hands back an empty canvas above 4096 × 4096 pixels.
const MAX_EDGE = 4096

export async function renderCrop(bitmap: ImageBitmap, crop: PhotoCrop): Promise<Blob> {
  const scale = Math.min(1, MAX_EDGE / Math.max(crop.width, crop.height))
  const cut = await encode(bitmap, {
    width: Math.max(1, Math.round(crop.width * scale)),
    height: Math.max(1, Math.round(crop.height * scale)),
    source: crop,
  })
  if (cut === null) throw new Error('Das Foto konnte nicht zugeschnitten werden.')
  return cut
}
