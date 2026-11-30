// Reading a recipe link from a QR code (#405). The browser's own BarcodeDetector where it reads QR codes (Chrome on
// Android and macOS); everywhere else jsQR, loaded only when a code is actually read so it stays out of every page chunk.

export const QR_NO_LINK = 'Der QR-Code enthält keinen Link.'
export const QR_NOT_FOUND = 'Kein QR-Code gefunden.'

// Only a web address is a recipe link, the same rule as the address field. Other codes (WIFI:, otpauth:, plain text)
// are not.
export function linkFromQr(text: string): string | null {
  const trimmed = text.trim()
  return /^https?:\/\/\S+$/i.test(trimmed) ? trimmed : null
}

// A picture may hold several codes: the first link counts.
export function firstLink(texts: readonly string[]): string | null {
  for (const text of texts) {
    const link = linkFromQr(text)
    if (link !== null) return link
  }
  return null
}

export type QrSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | ImageBitmap

// Not in TypeScript's DOM lib yet: just the part used here.
interface BarcodeDetectorLike {
  detect(source: QrSource): Promise<{ rawValue: string }[]>
}
interface BarcodeDetectorClass {
  new (options: { formats: string[] }): BarcodeDetectorLike
  getSupportedFormats(): Promise<string[]>
}

// undefined: not asked yet; null: the browser has none that reads QR codes.
let detector: Promise<BarcodeDetectorLike | null> | undefined

function nativeDetector(): Promise<BarcodeDetectorLike | null> {
  detector ??= (async () => {
    const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorClass }).BarcodeDetector
    if (!Detector) return null
    try {
      const formats = await Detector.getSupportedFormats()
      return formats.includes('qr_code') ? new Detector({ formats: ['qr_code'] }) : null
    } catch {
      return null
    }
  })()
  return detector
}

// The detector is chosen once per page load; tests swap globalThis.BarcodeDetector in between.
export function resetQrForTests() {
  detector = undefined
}

const sizeOf = (source: QrSource) =>
  source instanceof HTMLVideoElement
    ? { width: source.videoWidth, height: source.videoHeight }
    : source instanceof HTMLImageElement
      ? { width: source.naturalWidth, height: source.naturalHeight }
      : { width: source.width, height: source.height }

// The texts of every QR code found, none when there is none. `maxSide` scales big photos down before jsQR, which is slow
// on 12 MP; `live` skips jsQR's second pass for light-on-dark codes, so the camera loop stays quick.
export async function decodeQr(source: QrSource, { maxSide = 1000, live = false } = {}): Promise<string[]> {
  const native = await nativeDetector()
  if (native) {
    const codes = await native.detect(source)
    return codes.map((c) => c.rawValue)
  }

  const { width, height } = sizeOf(source)
  if (width === 0 || height === 0) return []
  const scale = Math.min(1, maxSide / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return []
  context.drawImage(source, 0, 0, w, h)
  const { data } = context.getImageData(0, 0, w, h)
  const { default: jsQR } = await import('jsqr')
  const code = jsQR(data, w, h, { inversionAttempts: live ? 'dontInvert' : 'attemptBoth' })
  return code ? [code.data] : []
}

// A chosen picture or a photo: first nearly whole, so a small printed code keeps its detail, then smaller, which helps
// jsQR with a code that fills the frame.
export async function decodeQrFile(file: Blob): Promise<string[]> {
  const bitmap = await createImageBitmap(file)
  try {
    const found = await decodeQr(bitmap, { maxSide: 2000 })
    // The browser's detector reads the picture whole either way; only jsQR gains from the second size.
    if (found.length > 0 || (await nativeDetector()) !== null) return found
    return await decodeQr(bitmap, { maxSide: 1000 })
  } finally {
    bitmap.close()
  }
}
