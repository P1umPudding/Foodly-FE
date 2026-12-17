import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, cn } from '@postxl/ui-components'
import { imageName } from '../../api/assets'
import { RecipeImage } from './RecipeImage'
import type { ImageRef } from '../../api/protocol'
import { FOCUS_RING } from '../focusRing'
import { TriggerButton } from '../TriggerButton'
import { reducedMotion } from '../../lib/reducedMotion'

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
type Gesture = { id: number; x: number; y: number; axis: 'x' | 'y' | null; samples: Sample[] }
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

  // A new index (from any source) starts the slide from the image shown so far, during render, so no frame shows the
  // new image unanimated.
  if (index !== shown) {
    const dir = hint?.to === index ? hint : null
    setHint(null)
    setShown(index)
    setDrag(null)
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
      else if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft') go(-1)
      else if (e.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, onClose])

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

  // Swipe: touch and pen only, so a mouse click on the stage still closes. Reset on every pointerdown, since
  // browsers usually send no click after a swipe and a stale flag would swallow the next tap.
  const onPointerDown = (e: React.PointerEvent) => {
    swiped.current = false
    if (e.pointerType === 'mouse') return
    // A second finger turns the gesture into a pinch: never a swipe.
    if (!e.isPrimary) {
      gesture.current = null
      setDrag(null)
      return
    }
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null, samples: [{ t: now(), x: e.clientX }] }
  }
  // Locks the axis once the finger moved far enough; a vertical gesture ends here and never pages.
  const track = (e: React.PointerEvent): number | null => {
    const g = gesture.current
    if (!g || g.id !== e.pointerId) return null
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (g.axis === null && Math.max(Math.abs(dx), Math.abs(dy)) >= AXIS_LOCK_PX) {
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      if (g.axis === 'x') stageRef.current?.setPointerCapture?.(e.pointerId)
    }
    if (g.axis === 'y') {
      gesture.current = null
      setDrag(null)
      return null
    }
    const t = now()
    g.samples = [...g.samples.filter((p) => t - p.t <= VELOCITY_WINDOW_MS), { t, x: e.clientX }]
    return g.axis === 'x' ? dx : null
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const dx = track(e)
    if (dx === null) return
    setSlide(null)
    setDrag({ dx: n < 2 ? dx * RUBBER_BAND : dx, back: false })
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const dx = track(e)
    const g = gesture.current
    gesture.current = null
    if (dx === null || !g) return
    swiped.current = true
    const width = stageRef.current?.clientWidth || window.innerWidth
    const first = g.samples[0]
    const ms = Math.max(1, now() - first.t)
    const fast = Math.abs(e.clientX - first.x) / ms > FAST_PX_PER_MS && Math.abs(dx) >= FAST_MIN_PX
    if (n > 1 && (Math.abs(dx) > width * PAGE_SHARE || fast)) go(dx < 0 ? 1 : -1, dx)
    else setDrag(calm ? null : { dx: 0, back: true })
  }
  const onPointerCancel = () => {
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
      <div className="flex h-14 shrink-0 items-center justify-between pl-5 pr-3">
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
        <div className="size-full overflow-hidden">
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
                  className="grid size-full shrink-0 place-items-center"
                  aria-hidden={!current || undefined}
                >
                  {/* Max sizes only (as in the mockup): the <img> box stays the visible image, so a click beside it
                  reaches the stage and closes. 140 px = top bar 56 + thumbnail strip 84, plus the safe-area insets the
                  backdrop pads. Reduced motion: the new image fades in (≤ 150 ms) instead of sliding. */}
                  <RecipeImage
                    key={images[i].id}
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
