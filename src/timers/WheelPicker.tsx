import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { Input, cn } from '@postxl/ui-components'
import { ROW_PX, dragSteps, momentumSteps, pad2, parseWheelText, stepValue } from './wheel'

// One alarm-clock style wheel of the timer form (#387): drag/flick, mouse wheel, keys, or tap the value to type it.
// The wheel itself is the spinbutton; while typing, a postxl Input takes its place (no nested controls).

const TAP_SLOP_PX = 4
const MOMENTUM_TICK_MS = 40
const INVALID_FLASH_MS = 600

type Props = {
  label: string // "Stunden", also the unit in aria-valuetext
  value: number
  onChange: (value: number) => void
  max: number
  wrap: boolean
  onEditingChange?: (editing: boolean) => void
}

type Drag = {
  startY: number
  startValue: number
  moved: boolean
  row: string | null
  lastSteps: number
  samples: { y: number; t: number }[]
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function WheelPicker({ label, value, onChange, max, wrap, onEditingChange }: Props) {
  const range = { max, wrap }
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [invalid, setInvalid] = useState(false)
  // Which side a value the wheel set itself slid in from; drives the snap animation, restarted per value via
  // `key`. Tied to that value, so a preset or reset from outside shows no (stale) direction.
  const [from, setFrom] = useState<{ value: number; side: 'below' | 'above' } | null>(null)

  const rootRef = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const momentum = useRef<number | null>(null)
  const invalidTimer = useRef<number | null>(null)
  const refocus = useRef(false)
  // Set on close, so a blur while the field unmounts can't commit a second time.
  const closed = useRef(false)
  // The value this wheel set last: the momentum chain stops once the value changed from outside (preset, reset).
  const lastSet = useRef(value)
  // Native listeners and the momentum chain outlive a render, so they read the latest props through refs.
  const latest = useRef({ value, onChange, range })
  useLayoutEffect(() => {
    latest.current = { value, onChange, range }
  })

  // `dir` is the step direction, not the value difference, so 59 → 00 still slides in from below.
  const set = (next: number, dir: number) => {
    if (next === latest.current.value) return
    setFrom({ value: next, side: dir > 0 ? 'below' : 'above' })
    latest.current.value = next
    lastSet.current = next
    latest.current.onChange(next)
  }
  const step = (delta: number) => set(stepValue(latest.current.value, delta, latest.current.range), delta)

  const stopMomentum = () => {
    if (momentum.current !== null) window.clearInterval(momentum.current)
    momentum.current = null
  }

  useEffect(() => {
    return () => {
      stopMomentum()
      if (invalidTimer.current !== null) window.clearTimeout(invalidTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false
      rootRef.current?.focus()
    }
  }, [editing])

  // React's onWheel is passive, so it can't keep the panel from scrolling along; a native listener can.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    let acc = 0
    const onWheel = (e: WheelEvent) => {
      const { value: current, range: r } = latest.current
      const dir = Math.sign(e.deltaY)
      if (dir === 0) return
      // Hours at their limit: let the page scroll on instead of swallowing the wheel.
      if (stepValue(current, dir, r) === current) return
      e.preventDefault()
      stopMomentum()
      // A mouse notch (line mode or a big pixel delta) is one step; trackpad pixels add up to a row.
      if (e.deltaMode !== 0 || Math.abs(e.deltaY) >= ROW_PX) {
        acc = 0
        step(dir)
        return
      }
      acc += e.deltaY
      if (Math.abs(acc) >= ROW_PX) {
        acc = 0
        step(dir)
      }
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    return () => root.removeEventListener('wheel', onWheel)
    // step/stopMomentum only touch refs; re-attach when the wheel element comes back after editing.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [editing])

  const openEdit = () => {
    stopMomentum()
    setText(pad2(latest.current.value))
    setInvalid(false)
    closed.current = false
    setEditing(true)
    onEditingChange?.(true)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const deltas: Record<string, number> = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }
    if (e.key in deltas) {
      e.preventDefault()
      stopMomentum()
      step(deltas[e.key])
    } else if (e.key === 'Enter') {
      e.preventDefault()
      openEdit()
    }
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    stopMomentum()
    e.currentTarget.setPointerCapture(e.pointerId)
    const row = (e.target as Element).closest('[data-row]')?.getAttribute('data-row') ?? null
    drag.current = {
      startY: e.clientY,
      startValue: latest.current.value,
      moved: false,
      lastSteps: 0,
      row,
      samples: [{ y: e.clientY, t: Date.now() }],
    }
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dy = e.clientY - d.startY
    if (Math.abs(dy) > TAP_SLOP_PX) d.moved = true
    const t = Date.now()
    d.samples = [...d.samples, { y: e.clientY, t }].filter((s) => t - s.t <= 100)
    if (!d.moved) return
    const steps = dragSteps(dy)
    if (steps !== d.lastSteps) set(stepValue(d.startValue, steps, latest.current.range), steps - d.lastSteps)
    d.lastSteps = steps
  }

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.moved) {
      // A tap: the middle value opens the text field, a neighbour steps to it.
      if (d.row === 'prev') step(-1)
      else if (d.row === 'next') step(1)
      else openEdit()
      return
    }
    // Speed over the last 100 ms before release, so holding still before letting go gives no flick.
    const t = Date.now()
    const recent = [...d.samples, { y: e.clientY, t }].filter((s) => t - s.t <= 100)
    if (recent.length < 2 || reducedMotion()) return
    const first = recent[0]
    const dt = t - first.t
    if (dt <= 0) return
    let left = momentumSteps((e.clientY - first.y) / dt)
    if (left === 0) return
    momentum.current = window.setInterval(() => {
      if (latest.current.value !== lastSet.current) return stopMomentum()
      const before = latest.current.value
      step(Math.sign(left))
      left -= Math.sign(left)
      // Done, or stuck at an hours limit.
      if (left === 0 || latest.current.value === before) stopMomentum()
    }, MOMENTUM_TICK_MS)
  }

  const close = (focusWheel: boolean) => {
    closed.current = true
    refocus.current = focusWheel
    setEditing(false)
    onEditingChange?.(false)
  }

  const commit = (focusWheel: boolean) => {
    if (invalid || closed.current) return
    const parsed = parseWheelText(text, max)
    if (parsed === null) {
      // Marked for a moment, then back to the previous value; nothing out of range is ever set.
      setInvalid(true)
      invalidTimer.current = window.setTimeout(() => {
        invalidTimer.current = null
        setInvalid(false)
        // Only if the user is still in the field; after a Tab away the focus stays where it went.
        close(focusWheel && document.activeElement?.closest('[data-wheel-edit]') != null)
      }, INVALID_FLASH_MS)
      return
    }
    set(parsed, parsed - latest.current.value)
    close(focusWheel)
  }

  const onInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      // Inside the timer form: Enter must not start the timer.
      e.preventDefault()
      commit(true)
    } else if (e.key === 'Escape') {
      // The panel keeps itself open for this (TimerPanel checks data-wheel-edit), so defaultPrevented may be set.
      if (invalidTimer.current !== null) window.clearTimeout(invalidTimer.current)
      invalidTimer.current = null
      setInvalid(false)
      close(true)
    }
  }

  if (editing) {
    return (
      <div className="flex h-30 w-14 items-center">
        <Input
          autoFocus
          data-wheel-edit=""
          value={text}
          onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 2))}
          onKeyDown={onInputKeyDown}
          onBlur={() => commit(false)}
          onFocus={(e) => e.currentTarget.select()}
          inputMode="numeric"
          enterKeyHint="done"
          maxLength={2}
          autoComplete="off"
          aria-label={`${label} eingeben`}
          aria-invalid={invalid || undefined}
          className={cn('h-10 text-center tabular-nums', invalid && 'border-destructive')}
        />
      </div>
    )
  }

  const prev = wrap || value > 0 ? pad2(stepValue(value, -1, range)) : ''
  const next = wrap || value < max ? pad2(stepValue(value, 1, range)) : ''

  return (
    <div
      ref={rootRef}
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      // "1 Minute", not "1 Minuten": the labels are plural forms ending in -n.
      aria-valuetext={`${value} ${value === 1 ? label.slice(0, -1) : label}`}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (drag.current = null)}
      // Assistive tech clicks without pointer events (detail 0); a real tap was handled in onPointerUp already.
      onClick={(e) => {
        if (e.detail === 0) openEdit()
      }}
      className="relative h-30 w-14 cursor-grab touch-none overflow-hidden rounded-md outline-none select-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
    >
      <div aria-hidden className="absolute inset-x-0 top-10 h-10 rounded-md bg-muted" />
      <div
        key={value}
        aria-hidden
        className={cn(
          'relative tabular-nums',
          from?.value === value && from.side === 'below' && 'animate-wheel-from-below',
          from?.value === value && from.side === 'above' && 'animate-wheel-from-above',
          'motion-reduce:animate-none',
        )}
      >
        <div data-row="prev" className="flex h-10 items-center justify-center text-muted-foreground">
          {prev}
        </div>
        <div data-row="value" className="flex h-10 items-center justify-center font-semibold text-foreground">
          {pad2(value)}
        </div>
        <div data-row="next" className="flex h-10 items-center justify-center text-muted-foreground">
          {next}
        </div>
      </div>
    </div>
  )
}
