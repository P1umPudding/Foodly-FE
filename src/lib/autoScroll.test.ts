import { describe, expect, it } from 'vitest'
import { EDGE_ZONE, MAX_STEP, autoScrollStep } from './autoScroll'

// A band from 60 (below the header) to 700 (above the tab bar).
const step = (y: number) => autoScrollStep(y, 60, 700)

describe('autoScrollStep', () => {
  it('is 0 outside the edge zones, including exactly at their inner border', () => {
    expect(step(380)).toBe(0)
    expect(step(60 + EDGE_ZONE)).toBe(0)
    expect(step(700 - EDGE_ZONE)).toBe(0)
  })

  it('scrolls up near the top and down near the bottom, faster closer to the edge', () => {
    expect(step(60 + 39)).toBe(-1)
    expect(step(60 + 20)).toBe(-6)
    expect(step(60 + 1)).toBe(-12)
    expect(step(700 - 39)).toBe(1)
    expect(step(700 - 20)).toBe(6)
    expect(step(700 - 1)).toBe(12)
  })

  it('goes full speed at and beyond an edge (over the header or the tab bar)', () => {
    expect(step(60)).toBe(-MAX_STEP)
    expect(step(10)).toBe(-MAX_STEP)
    expect(step(-50)).toBe(-MAX_STEP)
    expect(step(700)).toBe(MAX_STEP)
    expect(step(760)).toBe(MAX_STEP)
  })

  it('lets the nearer edge win in a band too short for two zones', () => {
    expect(autoScrollStep(110, 100, 150)).toBeLessThan(0)
    expect(autoScrollStep(140, 100, 150)).toBeGreaterThan(0)
  })
})
