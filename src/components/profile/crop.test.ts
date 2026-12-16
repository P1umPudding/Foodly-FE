import { expect, it } from 'vitest'
import { centredView, clampView, cropOf, MAX_ZOOM } from './crop'

const landscape = { width: 4000, height: 3000 }

it('starts with the largest centred square', () => {
  expect(cropOf(centredView(landscape), landscape)).toEqual({ x: 500, y: 0, size: 3000 })
})

it('keeps the square inside the picture and the zoom between 1 and the maximum', () => {
  expect(clampView({ zoom: 1, cx: 0, cy: 9999 }, landscape)).toEqual({ zoom: 1, cx: 1500, cy: 1500 })
  expect(clampView({ zoom: 0.2, cx: 2000, cy: 1500 }, landscape).zoom).toBe(1)
  const zoomed = clampView({ zoom: 10, cx: 4000, cy: 0 }, landscape)
  expect(zoomed.zoom).toBe(MAX_ZOOM)
  expect(cropOf(zoomed, landscape)).toEqual({ x: 3250, y: 0, size: 750 })
})
