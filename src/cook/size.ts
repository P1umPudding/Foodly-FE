// The recipe size as a search parameter, shared by the detail page and the cook mode (R4/R5).
// Portions recipes (hasPortions) carry `?servings=<n>`, fixed-size recipes `?factor=<x>`; each mode reads only
// its own key. Both are decimals with at most two places (#633). Missing or invalid values, and those outside the
// limits, mean factor 1. Field and steppers only produce values this module accepts, so every size a user can set
// survives a reload.
import { hasPortions } from '../api/views'

// What the steppers offer up to ×2; above, they go in whole steps.
export const FACTOR_SERIES = [0.25, 0.5, 0.75, 1, 1.5, 2] as const

const FACTOR_LIMITS = { min: 0.1, max: 20 }
export const SERVINGS_LIMITS = { min: 0.25, max: 999 }

const SERVINGS = 'servings'
const FACTOR = 'factor'

type Limits = { min: number; max: number }

// The range for typed values, steppers and the URL. A recipe's own size is always allowed, also when it lies outside
// (1200 cookies, or 0.1 in old data).
export function sizeLimits(sizeNumber: number | null): Limits {
  if (!hasPortions(sizeNumber) || sizeNumber === null) return FACTOR_LIMITS
  return { min: Math.min(SERVINGS_LIMITS.min, sizeNumber), max: Math.max(SERVINGS_LIMITS.max, sizeNumber) }
}

const inLimits = (value: number, { min, max }: Limits) => value >= min && value <= max

export function parseSize(params: URLSearchParams, sizeNumber: number | null): number {
  const portions = hasPortions(sizeNumber) && sizeNumber !== null
  // Strict on purpose: plain decimals only, no "0x2", "2e0", "007" or "+1.5".
  const raw = params.get(portions ? SERVINGS : FACTOR)
  if (raw === null || !/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(raw)) return 1
  const value = Number(raw)
  // Old bases can have more than two places; their rounded count still is the original size.
  if (portions && value === round2(sizeNumber)) return 1
  if (!inLimits(value, sizeLimits(sizeNumber))) return 1
  return portions ? value / sizeNumber : value
}

// The param that represents `factor`, or null when none does (outside the limits, or a fixed-size default).
function sizeParam(factor: number, sizeNumber: number | null): [string, string] | null {
  const portions = hasPortions(sizeNumber) && sizeNumber !== null
  if (!portions && factor === 1) return null
  const value = round2(portions ? factor * sizeNumber : factor)
  return inLimits(value, sizeLimits(sizeNumber)) ? [portions ? SERVINGS : FACTOR, String(value)] : null
}

// Copy of `params` with the size set for `factor`. Factor 1 drops the size, so the detail URL stays clean.
export function withSize(params: URLSearchParams, factor: number, sizeNumber: number | null): URLSearchParams {
  const next = new URLSearchParams(params)
  next.delete(SERVINGS)
  next.delete(FACTOR)
  const param = factor === 1 ? null : sizeParam(factor, sizeNumber)
  if (param) next.set(...param)
  return next
}

// Only the size of `params`: cook mode leaves for the detail page with the size and nothing else.
export function sizeOnly(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams()
  for (const key of [SERVINGS, FACTOR]) {
    const value = params.get(key)
    if (value !== null) next.set(key, value)
  }
  return next
}

// The cook-mode link keeps the size. A portions recipe names its servings even at the default (AC3).
export function cookHref(recipeId: number, factor: number, sizeNumber: number | null): string {
  const param = sizeParam(factor, sizeNumber)
  const query = param ? `?${new URLSearchParams([param]).toString()}` : ''
  return `/recipes/${recipeId}/cook${query}`
}

// A typed size: comma or point, more than 0. Anything else is null, and the field goes back to what it showed.
export function parseSizeInput(text: string): number | null {
  const typed = text.trim()
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(typed)) return null
  const value = Number(typed.replace(',', '.'))
  return value > 0 ? value : null
}

export function clampSize(value: number, sizeNumber: number | null): number {
  const { min, max } = sizeLimits(sizeNumber)
  return Math.min(max, Math.max(min, round2(value)))
}

// „1,25“, „3“: no grouping, so the field takes back what it shows.
export function formatSize(value: number): string {
  return round2(value).toLocaleString('de-DE', { maximumFractionDigits: 2, useGrouping: false })
}

// The next series value in the direction, above ×2 the next whole number. ×0.1 can only be typed: „−“ ends at ×0.25.
export function stepFactor(current: number, direction: 1 | -1): number {
  const top = FACTOR_SERIES[FACTOR_SERIES.length - 1]
  if (direction === 1) {
    return FACTOR_SERIES.find((f) => f > current) ?? Math.min(FACTOR_LIMITS.max, Math.floor(current) + 1)
  }
  if (current > top) return Math.max(top, Math.ceil(current) - 1)
  return FACTOR_SERIES.reduce<number>((below, f) => (f < current ? f : below), Math.min(current, FACTOR_SERIES[0]))
}

// Whole servings around `current`. The base can be a fraction (e.g. 2.5): stepping passes through it (3 → 2.5 → 2), so
// the original size stays reachable.
export function stepServings(current: number, direction: 1 | -1, base: number): number {
  const next = direction === 1 ? Math.floor(current) + 1 : Math.ceil(current) - 1
  const passesBase = direction === 1 ? current < base && base < next : next < base && base < current
  return passesBase ? base : Math.max(Math.min(SERVINGS_LIMITS.min, base), next)
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100
}
