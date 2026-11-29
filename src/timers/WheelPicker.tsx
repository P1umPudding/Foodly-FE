import { useEffect, useRef, useState } from 'react'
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

type Drag = { startY: number; startValue: number; moved: boolean; row: string | null; samples: { y: number; t: number }[] }

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function WheelPicker({ label, value, onChange, max, wrap, onEditingChange }: Props) {
  const range = { max, wrap }
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [invalid, setInvalid] = useState(false)
  // Which side the current value slid in from; drives the snap animation, restarted per value via `key`.
  const [from, setFrom] = useState<'below' | 'above' | null>(null)

  const rootRef = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const momentum = useRef<number | null>(null)
  const invalidTimer = useRef<number | null>(null)
  const refocus = useRef(false)
  // Native listeners and the momentum chain outlive a render, so they read the latest props through refs.
  const latest = useRef({ value, onChange, range })
  latest.current = { value, onChange, range }

  const set = (next: number) => {
    const current = latest.current.value
    if (next === current) return
    setFrom(next > current ? 'below' : 'above')
    latest.current.value = next
    latest.current.onChange(next)
  }
  const step = (delta: number) => set(stepValue(latest.current.value, delta, latest.current.range))

  const stopMomentum = () => {
    if (momentum.current !== null) window.clearInterval(momentum.current)
    momentum.current = null
  }

  useEffect(() => {
    onEditingChange?.(editing)
  }, [editing, onEditingChange])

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
      row,
      samples: [{ y: e.clientY, t: e.timeStamp }],
    }
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dy = e.clientY - d.startY
    if (Math.abs(dy) > TAP_SLOP_PX) d.moved = true
    d.samples = [...d.samples, { y: e.clientY, t: e.timeStamp }].filter((s) => e.timeStamp - s.t <= 100)
    if (d.moved) set(stepValue(d.startValue, dragSteps(dy), latest.current.range))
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
    const first = d.samples[0]
    const dt = e.timeStamp - first.t
    if (dt <= 0 || reducedMotion()) return
    let left = momentumSteps((e.clientY - first.y) / dt)
    if (left === 0) return
    momentum.current = window.setInterval(() => {
      const before = latest.current.value
      step(Math.sign(left))
      left -= Math.sign(left)
      // Done, or stuck at an hours limit.
      if (left === 0 || latest.current.value === before) stopMomentum()
    }, MOMENTUM_TICK_MS)
  }

  // Set on close, so a blur while the field unmounts can't commit a second time.
  const closed = useRef(false)
  const close = (focusWheel: boolean) => {
    closed.current = true
    refocus.current = focusWheel
    setEditing(false)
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
        close(focusWheel)
      }, INVALID_FLASH_MS)
      return
    }
    set(parsed)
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
      aria-valuetext={`${value} ${label}`}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (drag.current = null)}
      className="relative h-30 w-14 cursor-grab touch-none overflow-hidden rounded-md outline-none select-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
    >
      <div aria-hidden className="absolute inset-x-0 top-10 h-10 rounded-md bg-muted" />
      <div
        key={value}
        aria-hidden
        className={cn(
          'relative tabular-nums',
          from === 'below' && 'animate-wheel-from-below',
          from === 'above' && 'animate-wheel-from-above',
          'motion-reduce:animate-none',
        )}
      >
        <div data-row="prev" className="flex h-10 items-center justify-center text-muted-foreground">
          {prev}
        </div>
        <div data-row="value" className="flex h-10 items-center justify-center text-lg font-semibold text-foreground">
          {pad2(value)}
        </div>
        <div data-row="next" className="flex h-10 items-center justify-center text-muted-foreground">
          {next}
        </div>
      </div>
    </div>
  )
}
