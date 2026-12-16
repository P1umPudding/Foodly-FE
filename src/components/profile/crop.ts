// The square cut of the profile picture (#576). `zoom` 1 = the shorter edge fills the square; the centre is in bitmap
// pixels and always keeps the square inside the picture.
import type { SquareCrop } from '../../api/profilePicture'

export type CropView = { zoom: number; cx: number; cy: number }
export type Size = { width: number; height: number }

export const MAX_ZOOM = 4

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export const cropSize = (zoom: number, { width, height }: Size) => Math.min(width, height) / zoom

export function centredView({ width, height }: Size): CropView {
  return { zoom: 1, cx: width / 2, cy: height / 2 }
}

export function clampView(view: CropView, size: Size): CropView {
  const zoom = clamp(view.zoom, 1, MAX_ZOOM)
  const half = cropSize(zoom, size) / 2
  return { zoom, cx: clamp(view.cx, half, size.width - half), cy: clamp(view.cy, half, size.height - half) }
}

export function cropOf(view: CropView, size: Size): SquareCrop {
  const edge = cropSize(view.zoom, size)
  return { x: view.cx - edge / 2, y: view.cy - edge / 2, size: edge }
}
