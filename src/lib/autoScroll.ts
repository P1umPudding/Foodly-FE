// Auto-scroll while dragging near the edge of the visible band (#380): the closer to the edge, the faster.

export const EDGE_ZONE = 40
export const MAX_STEP = 12

// px per frame for a pointer at `y` (client coordinates) in the band [top, bottom]: negative scrolls up, positive
// down, 0 outside both zones. At or beyond an edge (over the header or the tab bar, or outside the window) it's the
// full speed. In a band too short for two zones, the nearer edge wins.
export function autoScrollStep(y: number, top: number, bottom: number): number {
  const fromTop = y - top
  const fromBottom = bottom - y
  if (fromTop < EDGE_ZONE && fromTop <= fromBottom) return -step(fromTop)
  if (fromBottom < EDGE_ZONE) return step(fromBottom)
  return 0
}

function step(distance: number): number {
  if (distance <= 0) return MAX_STEP
  return Math.max(1, Math.round((MAX_STEP * (EDGE_ZONE - distance)) / EDGE_ZONE))
}

// The part of the window the page content scrolls through: below the sticky header, above the phone's tab bar.
// Found by their class hooks (`site-header`, `tab-bar`); without them, the whole window.
export function visibleBand(): { top: number; bottom: number } {
  const header = document.querySelector('.site-header')
  const tabBar = document.querySelector('.tab-bar')
  return {
    top: header ? header.getBoundingClientRect().bottom : 0,
    bottom: tabBar ? tabBar.getBoundingClientRect().top : window.innerHeight,
  }
}
