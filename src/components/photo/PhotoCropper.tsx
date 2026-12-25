// The photo with a free crop frame (#867): drag corners and edges, drag inside to move; corners and frame also take the
// arrow keys. The frame's place changes on every pointer move, so it goes in as custom properties, in percent of the
// photo (like AvatarCropper).
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { cn } from '@postxl/ui-components'
import type { PhotoCrop } from '../../api/cropPhoto'
import { FOCUS_RING } from '../focusRing'
import { moveFrame, pixelCrop, resizeFrame, type Handle, type Size } from './cropFrame'

// Smallest edge on the screen: two 40 px corner handles still leave room to grab the inside.
const MIN_SCREEN_EDGE = 72
// Arrow keys, as a share of the photo's shorter edge; with Shift the bigger one.
const KEY_STEP = 0.02
const BIG_KEY_STEP = 0.1

const ARROWS: Record<string, [x: number, y: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

type Part = { name: string; handle: Handle; className: string; mark: string }

const EDGES: Part[] = [
  {
    name: 'top',
    handle: { x: 0, y: -1 },
    className: 'inset-x-5 -top-5 h-10 cursor-ns-resize',
    mark: 'h-1 w-6',
  },
  {
    name: 'bottom',
    handle: { x: 0, y: 1 },
    className: 'inset-x-5 -bottom-5 h-10 cursor-ns-resize',
    mark: 'h-1 w-6',
  },
  {
    name: 'left',
    handle: { x: -1, y: 0 },
    className: 'inset-y-5 -left-5 w-10 cursor-ew-resize',
    mark: 'h-6 w-1',
  },
  {
    name: 'right',
    handle: { x: 1, y: 0 },
    className: 'inset-y-5 -right-5 w-10 cursor-ew-resize',
    mark: 'h-6 w-1',
  },
]

const CORNERS: Part[] = [
  {
    name: 'Ecke oben links',
    handle: { x: -1, y: -1 },
    className: '-top-5 -left-5 cursor-nwse-resize',
    mark: 'size-4',
  },
  {
    name: 'Ecke oben rechts',
    handle: { x: 1, y: -1 },
    className: '-top-5 -right-5 cursor-nesw-resize',
    mark: 'size-4',
  },
  {
    name: 'Ecke unten links',
    handle: { x: -1, y: 1 },
    className: '-bottom-5 -left-5 cursor-nesw-resize',
    mark: 'size-4',
  },
  {
    name: 'Ecke unten rechts',
    handle: { x: 1, y: 1 },
    className: '-right-5 -bottom-5 cursor-nwse-resize',
    mark: 'size-4',
  },
]

// The whole frame moves.
type Target = Handle | 'move'

export function PhotoCropper({
  src,
  size,
  frame,
  disabled,
  onChange,
}: {
  // Object URL of the photo; `size` is its decoded (upright) size in pixels.
  src: string
  size: Size
  frame: PhotoCrop
  disabled?: boolean
  onChange: (frame: PhotoCrop) => void
}) {
  const photo = useRef<HTMLDivElement>(null)
  // One finger at a time: a second one doesn't pull the frame away from the first.
  const drag = useRef<{ pointer: number; target: Target; from: PhotoCrop; x: number; y: number } | null>(null)
  // Only after a key press: during a drag every pixel would be read out.
  const [spoken, setSpoken] = useState('')

  // Photo pixels per screen pixel.
  const scale = () => size.width / (photo.current?.getBoundingClientRect().width || size.width)
  const changed = (from: PhotoCrop, target: Target, dx: number, dy: number) =>
    target === 'move'
      ? moveFrame(from, dx, dy, size)
      : resizeFrame(from, target, dx, dy, size, MIN_SCREEN_EDGE * scale())

  const dragging = (target: Target) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (disabled || drag.current || e.button !== 0) return
      // The handles lie inside the frame, which would otherwise start moving too.
      e.stopPropagation()
      e.currentTarget.setPointerCapture?.(e.pointerId)
      drag.current = { pointer: e.pointerId, target, from: frame, x: e.clientX, y: e.clientY }
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const start = drag.current
      if (disabled || !start || start.pointer !== e.pointerId || start.target !== target) return
      onChange(changed(start.from, target, (e.clientX - start.x) * scale(), (e.clientY - start.y) * scale()))
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onLostPointerCapture: stop,
  })
  function stop(e: PointerEvent<HTMLElement>) {
    if (drag.current?.pointer === e.pointerId) drag.current = null
  }

  const keys = (target: Target) => (e: KeyboardEvent<HTMLElement>) => {
    const arrow = ARROWS[e.key]
    if (!arrow || disabled || e.target !== e.currentTarget) return
    e.preventDefault()
    const step = Math.min(size.width, size.height) * (e.shiftKey ? BIG_KEY_STEP : KEY_STEP)
    const next = changed(frame, target, arrow[0] * step, arrow[1] * step)
    onChange(next)
    const { x, y, width, height } = pixelCrop(next, size)
    setSpoken(`Ausschnitt ${width} mal ${height} Pixel, ${x} von links, ${y} von oben`)
  }

  const place = {
    '--crop-ratio': size.width / size.height,
    '--crop-l': `${(frame.x / size.width) * 100}%`,
    '--crop-t': `${(frame.y / size.height) * 100}%`,
    '--crop-w': `${(frame.width / size.width) * 100}%`,
    '--crop-h': `${(frame.height / size.height) * 100}%`,
  } as CSSProperties
  const framed = 'absolute top-(--crop-t) left-(--crop-l) h-(--crop-h) w-(--crop-w)'

  return (
    // The stage takes the space the dialog leaves; the photo fits into it as a whole. The padding is the room the
    // handles need outside the photo.
    <div className="min-h-0 flex-1 touch-none p-5 select-none">
      <div className="[container-type:size] flex size-full items-center justify-center">
        <div
          ref={photo}
          // eslint-disable-next-line no-restricted-syntax -- continuous drag position, see the file header
          style={place}
          className="relative aspect-(--crop-ratio) w-[min(100cqw,calc(100cqh*var(--crop-ratio)))]"
        >
          <div className="absolute inset-0 overflow-hidden">
            <img src={src} alt="Aufgenommenes Foto" draggable={false} className="pointer-events-none size-full" />
            {/* Everything outside the frame, as its shadow. */}
            <div className={cn(framed, 'pointer-events-none shadow-[0_0_0_9999px_rgb(0_0_0/0.6)]')} />
          </div>
          <div
            role="group"
            aria-label="Ausschnitt. Mit den Pfeiltasten verschieben."
            tabIndex={disabled ? -1 : 0}
            data-testid="crop-frame"
            {...dragging('move')}
            onKeyDown={keys('move')}
            className={cn(
              framed,
              'border border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)] focus-visible:ring-ring',
              FOCUS_RING,
              !disabled && 'cursor-move',
            )}
          >
            {EDGES.map(({ name, handle, className, mark }) => (
              <div
                key={name}
                data-testid={`crop-edge-${name}`}
                {...dragging(handle)}
                className={cn('absolute grid place-items-center', className)}
              >
                <span className={cn('rounded-sm bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]', mark)} />
              </div>
            ))}
            {CORNERS.map(({ name, handle, className, mark }) => (
              <div
                key={name}
                role="group"
                aria-label={`${name}. Mit den Pfeiltasten verschieben.`}
                tabIndex={disabled ? -1 : 0}
                {...dragging(handle)}
                onKeyDown={keys(handle)}
                className={cn(
                  'absolute grid size-10 place-items-center rounded-md focus-visible:ring-ring',
                  FOCUS_RING,
                  className,
                )}
              >
                <span className={cn('rounded-sm bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]', mark)} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <p role="status" className="sr-only">
        {spoken}
      </p>
    </div>
  )
}
