// Zoom math for the Lightbox (#614): a scale and a pan offset (px, from the stage centre) for the shown image. Pure, so
// the rules (limits, steps, zooming about a point, keeping the image over the stage) are tested without layout.

export type Zoom = { scale: number; x: number; y: number }
export type Box = { w: number; h: number }
export type Point = { x: number; y: number }

export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 }
export const MIN_SCALE = 1
export const MAX_SCALE = 4
// Double tap / double click toggles between 1× and this.
export const TOGGLE_SCALE = 2.5
// +/− and the buttons step through these.
export const ZOOM_STEPS = [1, 1.5, 2, 2.5, 3, 4]
// Below this after a pinch the image snaps back to 1×.
const SNAP_TO_ONE = 1.05

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

export const isZoomed = (z: Zoom) => z.scale > 1

// How far the scaled image may move: no further than its edges reach the stage's; not at all along an axis where it
// is smaller than the stage.
function limits(scale: number, image: Box, stage: Box): Point {
  return { x: Math.max(0, (image.w * scale - stage.w) / 2), y: Math.max(0, (image.h * scale - stage.h) / 2) }
}

export function clampPan(z: Zoom, image: Box, stage: Box): Zoom {
  const max = limits(z.scale, image, stage)
  return { scale: z.scale, x: clamp(z.x, -max.x, max.x), y: clamp(z.y, -max.y, max.y) }
}

// Zooms to `scale`, keeping the image point under `at` (relative to the stage centre) where it is.
export function zoomAt(z: Zoom, scale: number, at: Point, image: Box, stage: Box): Zoom {
  const s = clamp(scale, MIN_SCALE, MAX_SCALE)
  if (s === 1) return NO_ZOOM
  const k = s / z.scale
  return clampPan({ scale: s, x: at.x - (at.x - z.x) * k, y: at.y - (at.y - z.y) * k }, image, stage)
}

// The end of a pinch: a scale just above 1× counts as none.
export const settlePinch = (z: Zoom): Zoom => (z.scale < SNAP_TO_ONE ? NO_ZOOM : z)

export function stepScale(scale: number, dir: 1 | -1): number {
  if (dir === 1) return ZOOM_STEPS.find((s) => s > scale + 0.001) ?? MAX_SCALE
  return [...ZOOM_STEPS].reverse().find((s) => s < scale - 0.001) ?? MIN_SCALE
}

// Whether the image already touches the stage's edge on that side, so dragging further that way pages instead.
export function atEdge(z: Zoom, side: 'left' | 'right', image: Box, stage: Box): boolean {
  const max = limits(z.scale, image, stage).x
  return side === 'left' ? z.x >= max - 0.5 : z.x <= -max + 0.5
}

// Announced as „250 %“; in steps of 10 % so a pinch doesn't announce every frame.
export const zoomLabel = (scale: number) => `${Math.round(scale * 10) * 10} %`
