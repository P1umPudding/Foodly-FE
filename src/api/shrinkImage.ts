// Photos are shrunk on the device before POST /images (#524): phones deliver 3–8 MB at 12 MP+, and the backend stores
// and serves them as they come, also where only a small tile is shown.
//
// JPEG, not WebP: every browser and the native web views encode it via canvas (Safari's toBlob ignores 'image/webp'
// and would silently hand back PNG), and the backend has always accepted it. Re-encoding drops the EXIF block (GPS
// too), which is wanted; the rotation is baked into the pixels instead ('from-image').
const MAX_EDGE = 2048
const QUALITY = 0.85
const OUTPUT_TYPE = 'image/jpeg'
// Animation and vectors would be lost in a JPEG.
const UNTOUCHED = new Set(['image/gif', 'image/svg+xml'])

// Never throws: whatever can't be decoded or encoded here (e.g. HEIC in most browsers) goes up as before.
export async function shrinkImage(file: Blob): Promise<Blob> {
  if (UNTOUCHED.has(file.type) || typeof createImageBitmap !== 'function') return file
  const bitmap = await decode(file)
  if (bitmap === null) return file
  try {
    const longest = Math.max(bitmap.width, bitmap.height)
    if (longest <= MAX_EDGE) return file
    const scale = MAX_EDGE / longest
    const width = Math.round(bitmap.width * scale)
    const height = Math.round(bitmap.height * scale)
    const shrunk = await encode(bitmap, { width, height })
    return shrunk !== null && shrunk.size < file.size ? shrunk : file
  } catch {
    return file
  } finally {
    bitmap.close()
  }
}

// Also used for the profile picture (profilePicture.ts).
export async function decode(file: Blob): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    // Some engines reject the option value instead of ignoring it; their default orientation handling then applies.
    return createImageBitmap(file).catch(() => null)
  }
}

// `source`: the part of the bitmap to draw (whole bitmap when left out), scaled to width × height.
export type EncodeTarget = {
  width: number
  height: number
  source?: { x: number; y: number; width: number; height: number }
  type?: string
}

export async function encode(bitmap: ImageBitmap, target: EncodeTarget): Promise<Blob | null> {
  const { width, height, type = OUTPUT_TYPE } = target
  if (typeof OffscreenCanvas === 'function') {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) return null
    draw(context, bitmap, target)
    return canvas.convertToBlob({ type, quality: QUALITY })
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  draw(context, bitmap, target)
  return new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY))
}

function draw(
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  { width, height, source }: EncodeTarget,
) {
  // JPEG has no alpha: transparent PNG areas would turn black.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.imageSmoothingQuality = 'high'
  if (source) context.drawImage(bitmap, source.x, source.y, source.width, source.height, 0, 0, width, height)
  else context.drawImage(bitmap, 0, 0, width, height)
}
