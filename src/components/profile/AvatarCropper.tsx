// The square cut for the profile picture (#576), without a crop library: the picture moves under a round window (drag,
// arrow keys) and zooms (slider, wheel, two fingers). The window shows exactly what the avatar will show.
// The picture's place and width are continuous values that change on every pointer move, so they go in as custom
// properties (like `--vv-inset` on BottomSheet); percentages of the window, so no measuring is needed to draw.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { Slider } from '@postxl/ui-components'
import type { SquareCrop } from '../../api/profilePicture'
import { FOCUS_RING } from '../focusRing'
import { centredView, clampView, cropOf, cropSize, MAX_ZOOM, type CropView, type Size } from './crop'

const KEY_STEP = 0.05 // of the cut's edge
const ZOOM_STEP = 0.25

export function AvatarCropper({
  src,
  size,
  disabled,
  onChange,
}: {
  // Object URL of the chosen photo; `size` is its decoded (upright) size in pixels.
  src: string
  size: Size
  disabled?: boolean
  onChange: (crop: SquareCrop) => void
}) {
  // The caller keys the cropper per photo, so `size` never changes under a view.
  const [view, setView] = useState<CropView>(() => centredView(size))
  const windowRef = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ view: CropView; x: number; y: number; distance: number } | null>(null)

  const update = (next: CropView) => setView(clampView(next, size))

  useEffect(() => {
    onChange(cropOf(view, size))
  }, [view, size, onChange])

  const startGesture = () => {
    const points = [...pointers.current.values()]
    const [a, b] = points
    const x = points.reduce((sum, p) => sum + p.x, 0) / points.length
    const y = points.reduce((sum, p) => sum + p.y, 0) / points.length
    gesture.current = { view, x, y, distance: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0 }
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    startGesture()
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const points = [...pointers.current.values()]
    const [a, b] = points
    const start = gesture.current
    const zoom =
      b && start.distance > 0 ? start.view.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / start.distance) : start.view.zoom
    const x = points.reduce((sum, p) => sum + p.x, 0) / points.length
    const y = points.reduce((sum, p) => sum + p.y, 0) / points.length
    // Screen pixels → picture pixels at the zoom the gesture started with.
    const scale = cropSize(start.view.zoom, size) / (windowRef.current?.getBoundingClientRect().width || 1)
    update({ zoom, cx: start.view.cx - (x - start.x) * scale, cy: start.view.cy - (y - start.y) * scale })
  }

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
    // The finger that stays carries on from where the picture is now.
    if (pointers.current.size > 0) startGesture()
    else gesture.current = null
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const step = cropSize(view.zoom, size) * KEY_STEP
    const moves: Record<string, Partial<CropView>> = {
      ArrowLeft: { cx: view.cx - step },
      ArrowRight: { cx: view.cx + step },
      ArrowUp: { cy: view.cy - step },
      ArrowDown: { cy: view.cy + step },
      '+': { zoom: view.zoom + ZOOM_STEP },
      '=': { zoom: view.zoom + ZOOM_STEP },
      '-': { zoom: view.zoom - ZOOM_STEP },
    }
    const move = moves[e.key]
    if (!move) return
    e.preventDefault()
    update({ ...view, ...move })
  }

  // React's onWheel is passive, so it can't keep the page from scrolling.
  useEffect(() => {
    const element = windowRef.current
    if (!element || disabled) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setView((current) => clampView({ ...current, zoom: current.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1) }, size))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [disabled, size])

  const crop = cropOf(view, size)
  const placement = {
    '--crop-w': `${(size.width / crop.size) * 100}%`,
    '--crop-l': `${(-crop.x / crop.size) * 100}%`,
    '--crop-t': `${(-crop.y / crop.size) * 100}%`,
  } as CSSProperties

  return (
    // Moving the picture or the zoom must not drag the bottom sheet along.
    <div data-vaul-no-drag className="flex flex-col items-center gap-3">
      <div
        ref={windowRef}
        role="group"
        aria-label="Bildausschnitt. Mit den Pfeiltasten verschieben, mit Plus und Minus zoomen."
        tabIndex={disabled ? -1 : 0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
        data-testid="avatar-crop-window"
        className={`relative size-56 touch-none overflow-hidden rounded-full bg-muted select-none focus-visible:ring-ring ${FOCUS_RING} ${disabled ? 'opacity-50' : 'cursor-grab active:cursor-grabbing'}`}
      >
        <img
          src={src}
          alt=""
          draggable={false}
          // eslint-disable-next-line no-restricted-syntax -- continuous drag position, see the file header
          style={placement}
          className="pointer-events-none absolute top-(--crop-t) left-(--crop-l) h-auto w-(--crop-w) max-w-none"
        />
      </div>
      <Slider
        aria-label="Zoom"
        sliderVariant="gray"
        min={1}
        max={MAX_ZOOM}
        step={0.01}
        disabled={disabled}
        value={[view.zoom]}
        onValueChange={([zoom]) => update({ ...view, zoom })}
        className="w-56 touch:py-3 [&_[data-slot=slider-thumb]]:border-muted-foreground [&_[data-slot=slider-thumb]]:ring-muted-foreground/40 [&_[data-slot=slider-track]]:h-1 [&_[data-slot=slider-track]]:bg-divider"
      />
    </div>
  )
}
