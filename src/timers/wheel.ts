// Pure helpers for the duration wheels in the timer form (#387), kept apart so they can be tested without layout.

export const ROW_PX = 40

export type WheelRange = { max: number; wrap: boolean }

// Minutes and seconds run in a circle (59 → 00), hours stop at 0 and their max.
export function stepValue(value: number, delta: number, { max, wrap }: WheelRange): number {
  const next = value + delta
  if (wrap) return ((next % (max + 1)) + (max + 1)) % (max + 1)
  return Math.min(max, Math.max(0, next))
}

// Dragging up shows the next larger value, as in alarm-clock apps.
export function dragSteps(offsetPx: number): number {
  return -Math.round(offsetPx / ROW_PX)
}

// Extra steps after a flick: velocity in px/ms (positive = downward), capped so one flick can't spin forever.
export function momentumSteps(velocity: number): number {
  const steps = Math.min(10, Math.round(Math.abs(velocity) * 8))
  if (steps === 0) return 0
  return velocity > 0 ? -steps : steps
}

// Up to two digits; empty counts as 0. Anything else, or a value over `max`, is rejected (null).
export function parseWheelText(text: string, max: number): number | null {
  if (text === '') return 0
  if (!/^\d{1,2}$/.test(text)) return null
  const n = Number(text)
  return n <= max ? n : null
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}
