// How far the on-screen keyboard (or any browser chrome) covers the bottom of the layout viewport, as `--vv-inset`
// (plus the visible height above it, `--vv-height`) on the element the returned ref is attached to (#220). iOS Safari, and Chrome on Android by default
// (interactive-widget=resizes-visual), overlay the keyboard instead of resizing the page, so a sheet fixed to the
// bottom would slide under it; the sheet reads the variable to lift itself. We don't opt into resizes-content
// instead: it would also push the tab bar and "+" button up over every focused field in the app.
// Setting a custom property from code is the sanctioned inline exception (CLAUDE.md): the value is continuous and
// changes while the keyboard animates, so no Tailwind class can carry it.
import { useCallback, useRef, useSyncExternalStore } from 'react'

export const VV_INSET_VAR = '--vv-inset'
// The visible height above the keyboard. Not layout height minus the inset: iOS also scrolls the visual viewport
// down to the focused field (offsetTop), and a sheet as tall as layout minus inset would lose its head above it.
export const VV_HEIGHT_VAR = '--vv-height'

// Pinch-zoom shrinks the visual viewport too; that isn't a keyboard, so it mustn't lift or shrink anything.
// Tolerance: after zooming back out, Android may report a scale like 0.99999.
function unzoomedViewport() {
  const vv = window.visualViewport
  return vv && Math.abs(vv.scale - 1) <= 0.01 ? vv : null
}

export function visualViewportInset(): number {
  const vv = unzoomedViewport()
  if (!vv) return 0
  const layoutHeight = document.documentElement.clientHeight
  return Math.max(0, Math.round(layoutHeight - vv.height - vv.offsetTop))
}

export function visualViewportHeight(): number {
  return Math.round(unzoomedViewport()?.height ?? document.documentElement.clientHeight)
}

export function useVisualViewportInset<T extends HTMLElement>() {
  const detach = useRef<(() => void) | null>(null)
  // Stable, so a re-render (e.g. typing in the sheet) doesn't detach and re-attach the listeners.
  return useCallback((el: T | null) => {
    detach.current?.()
    detach.current = null
    const vv = window.visualViewport
    if (!el || !vv) return
    const update = () => {
      el.style.setProperty(VV_INSET_VAR, `${visualViewportInset()}px`)
      el.style.setProperty(VV_HEIGHT_VAR, `${visualViewportHeight()}px`)
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    detach.current = () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
}

// Below this the inset is browser chrome (a collapsing address bar), not a keyboard.
const KEYBOARD_MIN = 100

function subscribeViewport(onChange: () => void) {
  const vv = window.visualViewport
  vv?.addEventListener('resize', onChange)
  vv?.addEventListener('scroll', onChange)
  return () => {
    vv?.removeEventListener('resize', onChange)
    vv?.removeEventListener('scroll', onChange)
  }
}

// The largest page height seen at the current width: a page that shrank well below it shrank for the keyboard. A new
// width (turned phone) starts over.
let tallest = { width: 0, height: 0 }
function pageShrunk(): boolean {
  const { innerWidth: width, innerHeight: height } = window
  if (width !== tallest.width) tallest = { width, height }
  else if (height > tallest.height) tallest.height = height
  return tallest.height - height >= KEYBOARD_MIN
}

function subscribeKeyboard(onChange: () => void) {
  const off = subscribeViewport(onChange)
  window.addEventListener('resize', onChange)
  return () => {
    off()
    window.removeEventListener('resize', onChange)
  }
}

// An on-screen keyboard is open (#642): it overlays the page (browsers; the visual viewport shrinks), or the page
// shrank for it (an Android WebView with adjustResize, Chrome with resizes-content).
export function useKeyboardOpen(): boolean {
  return useSyncExternalStore(subscribeKeyboard, () => visualViewportInset() >= KEYBOARD_MIN || pageShrunk())
}
