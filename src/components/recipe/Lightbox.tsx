import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react'
import { Button, cn } from '@postxl/ui-components'
import { imageName } from '../../api/assets'
import { RecipeImage } from './RecipeImage'
import type { ImageRef } from '../../api/protocol'
import { FOCUS_RING } from '../focusRing'
import { TriggerButton } from '../TriggerButton'
import { reducedMotion } from '../../lib/reducedMotion'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import {
  MAX_SCALE,
  NO_ZOOM,
  TOGGLE_SCALE,
  atEdge,
  clampPan,
  isZoomed,
  settlePinch,
  stepScale,
  zoomAt,
  zoomLabel,
  type Box,
  type Point,
  type Zoom,
} from './lightboxZoom'

// Fullscreen image viewer (mockup `lb=<n>`). A click on the empty stage or the top bar closes it; clicks on
// the image, counter, controls and thumbnail strip don't bubble up. Phone: no arrow buttons, swipe instead.
// The background is a fixed near-black in both themes, as in the mockup.
// Changing the image slides (#613): the old one out, the new one in from its side; on touch the image follows the
// finger with the neighbours beside it. Reduced motion: a short cross-fade instead, dragging snaps without motion.

// The axis is decided after this much movement; a vertical gesture never pages.
const AXIS_LOCK_PX = 10
// A release pages when the image moved more than this share of the stage, or the swipe was fast.
const PAGE_SHARE = 0.2
const FAST_PX_PER_MS = 0.5
const FAST_MIN_PX = 30
const VELOCITY_WINDOW_MS = 100
// With one image the drag only gives way a little (rubber band).
const RUBBER_BAND = 0.3
// Fallback for a transitionend that never comes (tab hidden, jsdom): a bit longer than the 250 ms slide.
const SLIDE_FALLBACK_MS = 400

type Sample = { t: number; x: number }
// `mode`: what a one-finger (or, zoomed, mouse) gesture does once its axis is locked: page (swipe) or move the zoomed
// image (pan). Zoomed, it pages only when the image already touches the edge it is pulled away from (#614).
type Gesture = {
  id: number
  x: number
  y: number
  axis: 'x' | 'y' | null
  samples: Sample[]
  zoom: Zoom
  mode: 'swipe' | 'pan' | null
  edges: { left: boolean; right: boolean }
}
type Pinch = { dist: number; mid: Point; zoom: Zoom }
// Two taps closer than this (time, distance) are a double tap.
const DOUBLE_TAP_MS = 300
const DOUBLE_TAP_PX = 30
// The wheel zooms smoothly: this much per pixel of wheel delta.
const WHEEL_ZOOM = 0.002
// A slide from `from` to `to`; `dx`: where a drag left the old image (0 for arrows, keys, thumbnails).
type Slide = { from: number; to: number; dir: 1 | -1; dx: number; phase: 'start' | 'run' }
// The live drag offset in px; `back`: springing back after a release that didn't page.
type Drag = { dx: number; back: boolean }

// Only buttons live in the lightbox. No visibility filter: Close is always first and, with arrows, a thumbnail
// always last, so the phone-hidden arrows are never a wrap target.
const now = () => performance.now()

const focusables = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])'),
]

export function Lightbox({
  images,
  index,
  onIndexChange,
  onClose,
}: {
  images: ImageRef[]
  index: number
  onIndexChange: (i: number) => void
  onClose: () => void
}) {
  const n = images.length
  // Which way the change to `to` slides: set by arrows, keys and swipes, so wrapping from the last image to the first
  // still runs like „weiter“. A thumbnail sets none and slides by index. State, not a ref: the render reads it, and
  // StrictMode renders twice.
  const [hint, setHint] = useState<{ to: number; dir: 1 | -1; dx: number } | null>(null)
  const go = useCallback(
    (delta: 1 | -1, dx = 0) => {
      const to = (index + delta + n) % n
      setHint({ to, dir: delta, dx })
      onIndexChange(to)
    },
    [index, n, onIndexChange],
  )
  const stripRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const swiped = useRef(false)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [slide, setSlide] = useState<Slide | null>(null)
  const [shown, setShown] = useState(index)
  const calm = reducedMotion()
  // Zoom of the shown image (#614); `animate`: a jump (double tap, +/−, reset) that eases, unlike pinch, pan and wheel.
  // `spoken`: the zoom the live region announces, set only once a change settles (a jump, the end of a pinch, the
  // wheel coming to rest), so a pinch doesn't queue dozens of announcements.
  const [zoom, setZoomState] = useState<{ z: Zoom; animate: boolean; spoken: string }>({
    z: NO_ZOOM,
    animate: false,
    spoken: '',
  })
  const setZoom = useCallback(
    (z: Zoom, animate = false) =>
      setZoomState((prev) => ({ z, animate, spoken: animate ? zoomLabel(z.scale) : prev.spoken })),
    [],
  )
  const announceZoom = useCallback(() => setZoomState((prev) => ({ ...prev, spoken: zoomLabel(prev.z.scale) })), [])
  const wheelRest = useRef<number | undefined>(undefined)
  useEffect(() => {
    return () => window.clearTimeout(wheelRest.current)
  }, [])
  const zoomRef = useRef(zoom.z)
  zoomRef.current = zoom.z
  const clipRef = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const pinch = useRef<Pinch | null>(null)
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null)
  const lastPointerType = useRef('mouse')

  // A new index (from any source) starts the slide from the image shown so far, during render, so no frame shows the
  // new image unanimated.
  if (index !== shown) {
    const dir = hint?.to === index ? hint : null
    setHint(null)
    setShown(index)
    setDrag(null)
    // A new image starts unzoomed.
    setZoomState((prev) => ({ ...prev, z: NO_ZOOM, animate: false }))
    setSlide(
      calm || shown >= n
        ? null
        : { from: shown, to: index, dir: dir?.dir ?? (index > shown ? 1 : -1), dx: dir?.dx ?? 0, phase: 'start' },
    )
  }

  // The start position is painted (forced by the layout read) before the transition to the end position begins.
  useLayoutEffect(() => {
    if (slide?.phase !== 'start') return
    trackRef.current?.getBoundingClientRect()
    setSlide({ ...slide, phase: 'run' })
  }, [slide])

  const endMotion = useCallback(() => {
    setSlide(null)
    setDrag((d) => (d?.back ? null : d))
  }, [])
  const moving = slide?.phase === 'run' || drag?.back === true
  useEffect(() => {
    if (!moving) return
    const done = window.setTimeout(endMotion, SLIDE_FALLBACK_MS)
    return () => window.clearTimeout(done)
  }, [moving, endMotion])

  // The image's size at rest and the visible stage, for the pan limits; without an <img> (placeholder) the stage.
  const boxes = useCallback((): { image: Box; stage: Box } => {
    const clip = clipRef.current
    const stage = { w: clip?.clientWidth ?? 0, h: clip?.clientHeight ?? 0 }
    const img = clip?.querySelector<HTMLElement>('[data-current] img')
    return { image: img ? { w: img.offsetWidth, h: img.offsetHeight } : stage, stage }
  }, [])
  // A screen point relative to the stage centre, where the image sits at rest.
  const fromCentre = (clientX: number, clientY: number): Point => {
    const r = clipRef.current?.getBoundingClientRect()
    return r ? { x: clientX - (r.left + r.width / 2), y: clientY - (r.top + r.height / 2) } : { x: 0, y: 0 }
  }
  const zoomTo = useCallback(
    (scale: number, at: Point, animate: boolean) => {
      const { image, stage } = boxes()
      setZoom(zoomAt(zoomRef.current, scale, at, image, stage), animate)
    },
    [boxes, setZoom],
  )
  const zoomStep = useCallback(
    (dir: 1 | -1) => zoomTo(stepScale(zoomRef.current.scale, dir), { x: 0, y: 0 }, true),
    [zoomTo],
  )
  const toggleZoomAt = (at: Point) => zoomTo(isZoomed(zoomRef.current) ? 1 : TOGGLE_SCALE, at, true)

  // Restoring in the cleanup covers every close path (Esc, Close, backdrop) and an unmount by the caller.
  useEffect(() => {
    const trigger = document.activeElement
    const dialog = dialogRef.current
    if (dialog) (focusables(dialog)[0] ?? dialog).focus()
    return () => {
      if (trigger instanceof HTMLElement && trigger !== document.body && trigger.isConnected) trigger.focus()
    }
  }, [])

  useEffect(() => {
    const trapTab = (e: KeyboardEvent) => {
      const dialog = dialogRef.current
      if (!dialog || e.ctrlKey || e.altKey || e.metaKey) return
      const items = focusables(dialog)
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      // Outside or on the container itself (after a click on the image or the counter): pull focus back in.
      const outside = !(active instanceof Node) || !dialog.contains(active) || active === dialog
      let target: HTMLElement | undefined
      if (outside) target = e.shiftKey ? last : first
      else if (e.shiftKey && active === first) target = last
      else if (!e.shiftKey && active === last) target = first
      if (!target) return
      e.preventDefault()
      target.focus()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') trapTab(e)
      // Zoomed, the first Esc only resets the zoom.
      else if (e.key === 'Escape') {
        if (isZoomed(zoomRef.current)) setZoom(NO_ZOOM, true)
        else onClose()
      } else if (e.key === 'ArrowLeft') go(-1)
      else if (e.key === 'ArrowRight') go(1)
      // With Ctrl/Cmd these zoom the browser page: leave them to it.
      else if (e.ctrlKey || e.metaKey || e.altKey) return
      else if (e.key === '+' || e.key === '=') zoomStep(1)
      else if (e.key === '-') zoomStep(-1)
      else if (e.key === '0') setZoom(NO_ZOOM, true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, onClose, setZoom, zoomStep])

  // While open: hide the page scrollbar (padding-compensated, no jump) and
  // swallow manual scroll. Programmatic scrolling (caller's auto-scroll) is fine.
  useEffect(() => {
    const html = document.documentElement
    const scrollbarW = window.innerWidth - html.clientWidth
    const prevPad = html.style.paddingRight
    html.style.setProperty('scrollbar-width', 'none')
    if (scrollbarW > 0) html.style.paddingRight = `${scrollbarW}px`
    const swallow = (e: Event) => e.preventDefault()
    // The thumbnail strip stays finger-scrollable: on the phone it is the only direct way to pick an image.
    // Its touch-pan-x + overscroll-contain keep that drag from reaching the page behind.
    // Only one finger: a pinch that starts on the strip must still not zoom the page.
    const swallowTouch = (e: TouchEvent) => {
      if (e.touches.length === 1 && e.target instanceof Node && stripRef.current?.contains(e.target)) return
      e.preventDefault()
    }
    const swallowKeys = (e: KeyboardEvent) => {
      // Space on a focused button inside the lightbox activates it (no scroll); cancelling its keydown would
      // swallow the click. Buttons on the page behind stay blocked too, in case focus still lands there
      // (the focus trap keeps it inside otherwise).
      const t = e.target
      if (e.key === ' ' && t instanceof Element && t.closest('button') && dialogRef.current?.contains(t)) return
      if ([' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault()
    }
    window.addEventListener('wheel', swallow, { passive: false })
    window.addEventListener('touchmove', swallowTouch, { passive: false })
    window.addEventListener('keydown', swallowKeys)
    return () => {
      html.style.removeProperty('scrollbar-width')
      html.style.paddingRight = prevPad
      window.removeEventListener('wheel', swallow)
      window.removeEventListener('touchmove', swallowTouch)
      window.removeEventListener('keydown', swallowKeys)
    }
  }, [])

  // Keep the active thumbnail in the front third of the strip; clamp at the ends
  // (no looping).
  useEffect(() => {
    const strip = stripRef.current
    const tile = strip?.children[index] as HTMLElement | undefined
    if (!strip || !tile) return
    const target = tile.offsetLeft - strip.clientWidth / 3
    strip.scrollTo({ left: Math.max(0, Math.min(target, strip.scrollWidth - strip.clientWidth)), behavior: 'smooth' })
  }, [index])

  // Swipe: touch and pen only, so a mouse click on the stage still closes; zoomed, the mouse pans. Reset on every
  // pointerdown, since browsers usually send no click after a swipe and a stale flag would swallow the next tap.
  const onPointerDown = (e: React.PointerEvent) => {
    swiped.current = false
    lastPointerType.current = e.pointerType
    const z = zoomRef.current
    if (e.pointerType === 'mouse' && !isZoomed(z)) return
    // A new gesture: drop entries whose pointerup got lost (released outside the stage).
    if (e.isPrimary) pointers.current.clear()
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    // A second finger turns the gesture into a pinch: never a swipe.
    if (!e.isPrimary) {
      gesture.current = null
      setDrag(null)
      const [a, b] = [...pointers.current.values()]
      if (a && b) pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: midpoint(a, b), zoom: z }
      return
    }
    const { image, stage } = boxes()
    gesture.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      axis: null,
      samples: [{ t: now(), x: e.clientX }],
      zoom: z,
      mode: isZoomed(z) ? null : 'swipe',
      edges: { left: atEdge(z, 'left', image, stage), right: atEdge(z, 'right', image, stage) },
    }
  }
  // Locks the axis once the finger moved far enough; unzoomed, a vertical gesture ends here and never pages.
  const track = (e: React.PointerEvent): { dx: number; dy: number } | null => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return null
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (g.axis === null && Math.max(Math.abs(dx), Math.abs(dy)) >= AXIS_LOCK_PX) {
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      if (g.mode === null) g.mode = g.axis === 'x' && n > 1 && (dx > 0 ? g.edges.left : g.edges.right) ? 'swipe' : 'pan'
      if (g.axis === 'x' || g.mode === 'pan') stageRef.current?.setPointerCapture?.(e.pointerId)
    }
    if (g.axis === 'y' && g.mode === 'swipe') {
      gesture.current = null
      setDrag(null)
      return null
    }
    const t = now()
    g.samples = [...g.samples.filter((p) => t - p.t <= VELOCITY_WINDOW_MS), { t, x: e.clientX }]
    return g.axis === null ? null : { dx, dy }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const p = pinch.current
    if (p) {
      const [a, b] = [...pointers.current.values()]
      if (!a || !b) return
      swiped.current = true
      const mid = midpoint(a, b)
      const { image, stage } = boxes()
      const scaled = zoomAt(
        p.zoom,
        (p.zoom.scale * Math.hypot(a.x - b.x, a.y - b.y)) / p.dist,
        fromCentre(p.mid.x, p.mid.y),
        image,
        stage,
      )
      // The fingers moving together also move the image.
      setZoom(clampPan({ ...scaled, x: scaled.x + mid.x - p.mid.x, y: scaled.y + mid.y - p.mid.y }, image, stage))
      return
    }
    const moved = track(e)
    const g = gesture.current
    if (!moved || !g) return
    if (g.mode === 'pan') {
      swiped.current = true
      const { image, stage } = boxes()
      setZoom(clampPan({ ...g.zoom, x: g.zoom.x + moved.dx, y: g.zoom.y + moved.dy }, image, stage))
      return
    }
    if (g.axis !== 'x') return
    setSlide(null)
    setDrag({ dx: n < 2 ? moved.dx * RUBBER_BAND : moved.dx, back: false })
  }
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pinch.current) {
      if (pointers.current.size < 2) {
        pinch.current = null
        setZoom(settlePinch(zoomRef.current))
        announceZoom()
      }
      gesture.current = null
      return
    }
    const g = gesture.current
    const moved = track(e)
    gesture.current = null
    if (!g || g.id !== e.pointerId) return
    if (g.axis === null) return noteTap(e)
    swiped.current = true
    if (!moved || g.mode !== 'swipe' || g.axis !== 'x') return
    const { dx } = moved
    const width = stageRef.current?.clientWidth || window.innerWidth
    const first = g.samples[0]
    const ms = Math.max(1, now() - first.t)
    const fast = Math.abs(e.clientX - first.x) / ms > FAST_PX_PER_MS && Math.abs(dx) >= FAST_MIN_PX
    if (n > 1 && (Math.abs(dx) > width * PAGE_SHARE || fast)) go(dx < 0 ? 1 : -1, dx)
    else setDrag(calm ? null : { dx: 0, back: true })
  }
  // Touch and pen: a second tap close in time and place toggles the zoom there. A single tap does nothing on the
  // image, so it needn't wait. The mouse uses dblclick.
  const noteTap = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || onControl(e)) return
    const prev = lastTap.current
    const t = now()
    if (prev && t - prev.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < DOUBLE_TAP_PX) {
      lastTap.current = null
      swiped.current = true
      toggleZoomAt(fromCentre(e.clientX, e.clientY))
    } else lastTap.current = { t, x: e.clientX, y: e.clientY }
  }
  const onDoubleClick = (e: React.MouseEvent) => {
    if (lastPointerType.current !== 'mouse' || onControl(e)) return
    e.stopPropagation()
    toggleZoomAt(fromCentre(e.clientX, e.clientY))
  }
  const onWheel = (e: React.WheelEvent) => {
    // Firefox may count in lines (deltaMode 1); about 16 px each.
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
    zoomTo(zoomRef.current.scale * Math.exp(-delta * WHEEL_ZOOM), fromCentre(e.clientX, e.clientY), false)
    window.clearTimeout(wheelRest.current)
    wheelRest.current = window.setTimeout(announceZoom, 400)
  }
  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    pinch.current = null
    gesture.current = null
    setDrag(null)
  }
  // A click that ends a swipe (e.g. on an arrow or the empty stage) must neither step again nor close.
  // Keyboard clicks (detail 0) never end a swipe, so a stale flag can't swallow Enter on an arrow.
  const onClickCapture = (e: React.MouseEvent) => {
    if (!swiped.current || e.detail === 0) return
    swiped.current = false
    e.stopPropagation()
  }

  const stop = (e: React.MouseEvent) => e.stopPropagation()
  // postxl's ghost variant brings its own dark:hover background, which would win over a plain hover: class.
  const ctrl = cn(
    'size-10 rounded-md bg-white/10 text-white hover:bg-white/20 hover:text-white focus-visible:ring-white/60 dark:hover:bg-white/20 dark:hover:text-white',
    FOCUS_RING,
  )

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      // Like a Radix overlay, so the Android back button finds it (src/native/backButton.ts). It only renders while open.
      data-state="open"
      aria-label="Fotos"
      // Fallback focus target; not a control, so no ring on the near-black backdrop.
      tabIndex={-1}
      onClick={onClose}
      // The backdrop fills the whole screen, the controls stay clear of notch and home indicator (viewport-fit=cover).
      className="fixed inset-0 z-[100] flex cursor-zoom-out outline-none flex-col bg-[oklch(0.12_0_0)] pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-white"
    >
      <div className="flex h-14 shrink-0 touch-none items-center justify-between pl-5 pr-3">
        <span onClick={stop} aria-live="polite" className="cursor-default text-sm tabular-nums text-white/75">
          {`${index + 1} / ${n}`}
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Schließen"
          onClick={(e) => {
            stop(e)
            onClose()
          }}
          className={ctrl}
        >
          <X className="size-5" />
        </Button>
      </div>

      {/* touch-none: without it the browser takes over a horizontal drag and cancels the swipe
          (pointercancel). Pinch-zoom was already off through the window touchmove lock.
          The strip only lets single-finger drags through, and only horizontally (touch-pan-x). */}
      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClickCapture={onClickCapture}
        onDoubleClick={onDoubleClick}
        onWheel={onWheel}
        className="relative grid min-h-0 flex-1 touch-none place-items-center px-[72px] phone:px-0"
      >
        {n > 1 && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Vorheriges Bild"
            onClick={(e) => {
              stop(e)
              go(-1)
            }}
            className={cn('absolute left-4 top-1/2 -translate-y-1/2 phone:hidden', ctrl)}
          >
            <ChevronLeft className="size-5" />
          </Button>
        )}
        {/* The track: the shown image alone at rest; while dragging its neighbours beside it, while sliding the old
            and the new one. Its transform is the one inline style here (CLAUDE.md): it changes every frame. */}
        <div ref={clipRef} className="size-full overflow-hidden">
          <div
            ref={trackRef}
            data-testid="lightbox-track"
            onTransitionEnd={(e) => {
              if (e.target === e.currentTarget) endMotion()
            }}
            // eslint-disable-next-line react/forbid-dom-props -- per-frame drag and slide offset (CLAUDE.md)
            style={trackTransform(slide, drag, n)}
            className={cn(
              'flex size-full',
              (slide?.phase === 'run' || drag?.back) && 'transition-transform duration-250 ease-out',
            )}
          >
            {panels(slide, drag, index, n)
              .filter(({ i }) => i < n)
              .map(({ key, i, current }) => (
                <div
                  key={key}
                  data-current={current || undefined}
                  className="grid size-full shrink-0 place-items-center"
                  aria-hidden={!current || undefined}
                >
                  {/* The zoom (#614) scales this box about the stage centre; per-frame values, so inline (CLAUDE.md).
                      The lightbox shows the original image (/images/{hash}, there are no smaller variants); should
                      variants come, zooming must load the original. */}
                  <div
                    // eslint-disable-next-line react/forbid-dom-props -- per-frame zoom and pan (CLAUDE.md)
                    style={current && isZoomed(zoom.z) ? zoomTransform(zoom.z) : undefined}
                    className={cn(
                      'grid size-full place-items-center',
                      current && zoom.animate && !calm && 'transition-transform duration-200 ease-out',
                      current && isZoomed(zoom.z) && 'cursor-grab',
                    )}
                  >
                    {/* Max sizes only (as in the mockup): the <img> box stays the visible image, so a click beside it
                        reaches the stage and closes. 140 px = top bar 56 + thumbnail strip 84, plus the safe-area
                        insets the backdrop pads. Reduced motion: the new image fades in (≤ 150 ms) instead of sliding. */}
                    <RecipeImage
                      image={images[i]}
                      alt={current ? imageName(images[i]) : ''}
                      onClick={stop}
                      className={cn(
                        'max-h-[calc(100dvh-140px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] max-w-full cursor-default rounded-md object-contain phone:rounded-none',
                        calm && 'animate-lightbox-fade',
                      )}
                      fallbackClassName="h-[calc(100dvh-140px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-4xl cursor-default rounded-md bg-white/10 text-white/40 phone:max-w-none phone:rounded-none"
                    />
                  </div>
                </div>
              ))}
          </div>
        </div>
        {n > 1 && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Nächstes Bild"
            onClick={(e) => {
              stop(e)
              go(1)
            }}
            className={cn('absolute right-4 top-1/2 -translate-y-1/2 phone:hidden', ctrl)}
          >
            <ChevronRight className="size-5" />
          </Button>
        )}
        {/* Desktop only, like the arrows; the phone has pinch and double tap. */}
        <div onClick={stop} className="absolute right-4 bottom-4 flex gap-2 phone:hidden">
          {(
            [
              ['Verkleinern', -1, zoom.z.scale <= 1, ZoomOut],
              ['Vergrößern', 1, zoom.z.scale >= MAX_SCALE, ZoomIn],
            ] as const
          ).map(([label, dir, atLimit, Icon]) => (
            <Tooltip key={label}>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={label}
                  disabled={atLimit}
                  onClick={() => zoomStep(dir)}
                  className={ctrl}
                >
                  <Icon className="size-5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{label}</TooltipContent>
            </Tooltip>
          ))}
        </div>
        <span aria-live="polite" className="sr-only">
          {zoom.spoken}
        </span>
      </div>

      {n > 1 && (
        // Auto margins centre the tiles but collapse when they overflow, unlike justify-center, which would
        // cut off the first tiles.
        <div
          ref={stripRef}
          onClick={stop}
          className="relative flex shrink-0 cursor-default touch-pan-x gap-1.5 overflow-x-auto overscroll-contain p-3.5 [scrollbar-width:none] [&>:first-child]:ms-auto [&>:last-child]:me-auto"
        >
          {images.map((thumb, i) => (
            <TriggerButton
              key={thumb.id}
              variant="bare"
              onClick={() => onIndexChange(i)}
              aria-label={imageName(thumb)}
              aria-current={i === index || undefined}
              // Selection is the white border, focus the ring with an offset gap. Focus lifts the dimming,
              // or the ring would drop below 3:1 at 55 % opacity.
              className={cn(
                'size-14 shrink-0 cursor-pointer overflow-hidden rounded-md border-2 border-transparent transition-opacity phone:size-11',
                'focus-visible:ring-white/60 focus-visible:ring-offset-2 focus-visible:ring-offset-[oklch(0.12_0_0)]',
                i === index ? 'border-white' : 'opacity-55 hover:opacity-100 focus-visible:opacity-100',
              )}
            >
              <RecipeImage
                image={thumb}
                alt=""
                className="h-full w-full object-cover"
                fallbackClassName="h-full w-full bg-white/10 text-white/40"
              />
            </TriggerButton>
          ))}
        </div>
      )}
    </div>,
    document.body,
  )
}

type Panel = { key: string; i: number; current: boolean }

// The images on the track, left to right. Keyed by image, so an image already on screen keeps its <img> when a drag
// or a slide starts or ends (no blank frame while a large photo decodes); with a new image the reduced-motion fade
// runs on mount.
function panels(slide: Slide | null, drag: Drag | null, index: number, n: number): Panel[] {
  if (slide) {
    const old = { key: `img-${slide.from}`, i: slide.from, current: false }
    const next = { key: `img-${slide.to}`, i: slide.to, current: true }
    return slide.dir === 1 ? [old, next] : [next, old]
  }
  const current = { key: `img-${index}`, i: index, current: true }
  if (!drag || n < 2) return [current]
  const prev = (index - 1 + n) % n
  const next = (index + 1) % n
  return [
    { key: `img-${prev}`, i: prev, current: false },
    current,
    // With two images both neighbours are the other one.
    { key: next === prev ? `img-${next}-right` : `img-${next}`, i: next, current: false },
  ]
}

function trackTransform(slide: Slide | null, drag: Drag | null, n: number): React.CSSProperties | undefined {
  if (slide) {
    // dir 1: [old, new], from the old one (moved by the drag) to the new one; dir -1 mirrored.
    const [from, to] = slide.dir === 1 ? [0, -100] : [-100, 0]
    return { transform: slide.phase === 'start' ? `translateX(calc(${from}% + ${slide.dx}px))` : `translateX(${to}%)` }
  }
  if (!drag) return undefined
  // With neighbours the shown image is the middle one.
  const base = n < 2 ? 0 : -100
  return { transform: `translateX(calc(${base}% + ${drag.dx}px))` }
}

const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

const zoomTransform = (z: Zoom): React.CSSProperties => ({
  transform: `translate(${z.x}px, ${z.y}px) scale(${z.scale})`,
})

// Double clicks and taps on the arrows and the zoom buttons belong to them, not to the zoom.
const onControl = (e: React.SyntheticEvent) => e.target instanceof Element && e.target.closest('button') !== null
