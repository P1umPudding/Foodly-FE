// The free crop frame of a photo (#867). All values are pixels of the decoded, upright photo.
import type { PhotoCrop } from '../../api/cropPhoto'

export type Size = { width: number; height: number }
// Which edges a handle moves: -1 left/top, 1 right/bottom, 0 none.
export type Handle = { x: -1 | 0 | 1; y: -1 | 0 | 1 }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export const fullFrame = ({ width, height }: Size): PhotoCrop => ({ x: 0, y: 0, width, height })

export const isFullFrame = (frame: PhotoCrop, size: Size) => {
  const cut = pixelCrop(frame, size)
  return cut.width === size.width && cut.height === size.height
}

export function moveFrame(frame: PhotoCrop, dx: number, dy: number, size: Size): PhotoCrop {
  return {
    ...frame,
    x: clamp(frame.x + dx, 0, size.width - frame.width),
    y: clamp(frame.y + dy, 0, size.height - frame.height),
  }
}

// The opposite edge stays where it is. `min` is the smallest edge; a photo smaller than that keeps its full edge.
export function resizeFrame(
  frame: PhotoCrop,
  handle: Handle,
  dx: number,
  dy: number,
  size: Size,
  min: number,
): PhotoCrop {
  const [x, width] = resizeEdge(frame.x, frame.width, handle.x, dx, size.width, min)
  const [y, height] = resizeEdge(frame.y, frame.height, handle.y, dy, size.height, min)
  return { x, y, width, height }
}

function resizeEdge(
  start: number,
  length: number,
  side: Handle['x'],
  delta: number,
  max: number,
  min: number,
): [start: number, length: number] {
  if (side === 0) return [start, length]
  const end = start + length
  if (side === 1) return [start, clamp(length + delta, Math.min(min, max - start), max - start)]
  const next = clamp(start + delta, 0, Math.max(0, end - min))
  return [next, end - next]
}

// Whole pixels inside the photo.
export function pixelCrop(frame: PhotoCrop, size: Size): PhotoCrop {
  const x = clamp(Math.round(frame.x), 0, size.width - 1)
  const y = clamp(Math.round(frame.y), 0, size.height - 1)
  return {
    x,
    y,
    width: clamp(Math.round(frame.x + frame.width) - x, 1, size.width - x),
    height: clamp(Math.round(frame.y + frame.height) - y, 1, size.height - y),
  }
}
