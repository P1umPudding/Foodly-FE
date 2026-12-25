// The crop frame's arithmetic (#867), in photo pixels.
import { describe, expect, it } from 'vitest'
import { fullFrame, isFullFrame, moveFrame, pixelCrop, resizeFrame } from './cropFrame'

const SIZE = { width: 4000, height: 3000 }
const FRAME = { x: 1000, y: 500, width: 2000, height: 1000 }
const MIN = 300

describe('resizeFrame', () => {
  it.each([
    ['top left', { x: -1, y: -1 } as const, 100, 50, { x: 1100, y: 550, width: 1900, height: 950 }],
    ['bottom right', { x: 1, y: 1 } as const, 100, 50, { x: 1000, y: 500, width: 2100, height: 1050 }],
    ['top right', { x: 1, y: -1 } as const, -100, -50, { x: 1000, y: 450, width: 1900, height: 1050 }],
    ['left edge, only sideways', { x: -1, y: 0 } as const, 100, 50, { x: 1100, y: 500, width: 1900, height: 1000 }],
    ['bottom edge, only down', { x: 0, y: 1 } as const, 100, 50, { x: 1000, y: 500, width: 2000, height: 1050 }],
  ])('%s: the opposite side stays', (_, handle, dx, dy, expected) => {
    expect(resizeFrame(FRAME, handle, dx, dy, SIZE, MIN)).toEqual(expected)
  })

  it('stays inside the photo', () => {
    expect(resizeFrame(FRAME, { x: -1, y: -1 }, -9999, -9999, SIZE, MIN)).toEqual({
      x: 0,
      y: 0,
      width: 3000,
      height: 1500,
    })
    expect(resizeFrame(FRAME, { x: 1, y: 1 }, 9999, 9999, SIZE, MIN)).toEqual({
      x: 1000,
      y: 500,
      width: 3000,
      height: 2500,
    })
  })

  it('keeps the smallest size and never turns over', () => {
    expect(resizeFrame(FRAME, { x: -1, y: -1 }, 9999, 9999, SIZE, MIN)).toEqual({
      x: 2700,
      y: 1200,
      width: 300,
      height: 300,
    })
    expect(resizeFrame(FRAME, { x: 1, y: 1 }, -9999, -9999, SIZE, MIN)).toEqual({
      x: 1000,
      y: 500,
      width: 300,
      height: 300,
    })
  })

  it.each([
    [-1, 50],
    [1, 50],
    [-1, -50],
    [1, -50],
  ] as const)('a photo below the smallest size keeps its full edge (%i, %i)', (side, delta) => {
    const tiny = { width: 200, height: 100 }
    expect(resizeFrame(fullFrame(tiny), { x: side, y: side }, delta, delta, tiny, MIN)).toEqual(fullFrame(tiny))
  })
})

it('moveFrame keeps the size and stops at the edges', () => {
  expect(moveFrame(FRAME, 10, -20, SIZE)).toEqual({ ...FRAME, x: 1010, y: 480 })
  expect(moveFrame(FRAME, 9999, 9999, SIZE)).toEqual({ ...FRAME, x: 2000, y: 2000 })
  expect(moveFrame(FRAME, -9999, -9999, SIZE)).toEqual({ ...FRAME, x: 0, y: 0 })
  expect(moveFrame(fullFrame(SIZE), 50, 50, SIZE)).toEqual(fullFrame(SIZE))
})

it('pixelCrop gives whole pixels inside the photo', () => {
  expect(pixelCrop({ x: 10.4, y: 10.6, width: 99.8, height: 100.2 }, SIZE)).toEqual({
    x: 10,
    y: 11,
    width: 100,
    height: 100,
  })
  expect(pixelCrop({ x: 3999.8, y: 2999.8, width: 0.2, height: 0.2 }, SIZE)).toEqual({
    x: 3999,
    y: 2999,
    width: 1,
    height: 1,
  })
})

it('isFullFrame: only the whole photo', () => {
  expect(isFullFrame(fullFrame(SIZE), SIZE)).toBe(true)
  expect(isFullFrame({ x: 0, y: 0, width: 3999.8, height: 3000 }, SIZE)).toBe(true)
  expect(isFullFrame({ x: 0, y: 0, width: 3990, height: 3000 }, SIZE)).toBe(false)
  expect(isFullFrame({ x: 10, y: 0, width: 3990, height: 3000 }, SIZE)).toBe(false)
})
