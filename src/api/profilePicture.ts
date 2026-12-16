// The profile picture (#576): the chosen square of the photo, scaled to 512 × 512 and encoded anew, which keeps it small
// and drops EXIF (location too). WEBP where the canvas can encode it, else JPEG (Safari hands back PNG for WEBP).
import { decode, encode } from './shrinkImage'

export const PROFILE_PICTURE_EDGE = 512

// In bitmap pixels.
export type SquareCrop = { x: number; y: number; size: number }

export const decodeImage = decode

export async function renderProfilePicture(bitmap: ImageBitmap, crop: SquareCrop): Promise<Blob> {
  const target = {
    width: PROFILE_PICTURE_EDGE,
    height: PROFILE_PICTURE_EDGE,
    source: { x: crop.x, y: crop.y, width: crop.size, height: crop.size },
  }
  const webp = await encode(bitmap, { ...target, type: 'image/webp' })
  if (webp?.type === 'image/webp') return webp
  const jpeg = await encode(bitmap, { ...target, type: 'image/jpeg' })
  if (jpeg?.type !== 'image/jpeg') throw new Error('Das Bild konnte nicht aufbereitet werden.')
  return jpeg
}
