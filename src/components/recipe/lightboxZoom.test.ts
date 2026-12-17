import { describe, expect, it } from 'vitest'
import { NO_ZOOM, atEdge, clampPan, settlePinch, stepScale, zoomAt, zoomLabel } from './lightboxZoom'

const image = { w: 400, h: 300 }
const stage = { w: 400, h: 600 }

describe('lightbox zoom (#614)', () => {
  it('steps through 1, 1.5, 2, 2.5, 3, 4 and stops at the limits', () => {
    expect([1, 1.5, 2, 2.5, 3].map((s) => stepScale(s, 1))).toEqual([1.5, 2, 2.5, 3, 4])
    expect(stepScale(4, 1)).toBe(4)
    expect(stepScale(2.2, 1)).toBe(2.5)
    expect(stepScale(2.2, -1)).toBe(2)
    expect(stepScale(1, -1)).toBe(1)
  })

  it('zooms about a point, keeping it in place, within 1× to 4×', () => {
    // 2× about a point 100 px right of centre: the image moves 100 px left.
    expect(zoomAt(NO_ZOOM, 2, { x: 100, y: 0 }, image, stage)).toEqual({ scale: 2, x: -100, y: 0 })
    expect(zoomAt(NO_ZOOM, 9, { x: 0, y: 0 }, image, stage).scale).toBe(4)
    expect(zoomAt({ scale: 2, x: -100, y: 0 }, 0.5, { x: 0, y: 0 }, image, stage)).toEqual(NO_ZOOM)
  })

  it('keeps the image over the stage: no gap at an edge, no move where it is smaller', () => {
    // 2×: 800 × 600 on 400 × 600 → x within ±200, y fixed.
    expect(clampPan({ scale: 2, x: 500, y: 80 }, image, stage)).toEqual({ scale: 2, x: 200, y: 0 })
    expect(clampPan({ scale: 2, x: -500, y: 0 }, image, stage).x).toBe(-200)
  })

  it('knows when the image touches an edge', () => {
    expect(atEdge({ scale: 2, x: 200, y: 0 }, 'left', image, stage)).toBe(true)
    expect(atEdge({ scale: 2, x: 200, y: 0 }, 'right', image, stage)).toBe(false)
    expect(atEdge({ scale: 2, x: 0, y: 0 }, 'left', image, stage)).toBe(false)
    expect(atEdge(NO_ZOOM, 'right', image, stage)).toBe(true)
  })

  it('snaps a pinch just above 1× back to none, and names the zoom in 10 % steps', () => {
    expect(settlePinch({ scale: 1.03, x: 5, y: 0 })).toEqual(NO_ZOOM)
    expect(settlePinch({ scale: 1.2, x: 5, y: 0 })).toEqual({ scale: 1.2, x: 5, y: 0 })
    expect(zoomLabel(2.5)).toBe('250 %')
    expect(zoomLabel(1.234)).toBe('120 %')
  })
})
