// Grams for an amount of a catalog ingredient (#532/#550), for nutrition and the glossary. Order: the entry's own
// unit weight, metric units (volume only through the density), spoons and cups through the density, pieces through
// the piece weight (a Stange counts as one piece unless the entry has its own Stange weight, #616); anything else has
// no conversion. Null always means "unknown", never 0.
import { unitKey } from './unitKey'
import type { Ingredient } from '../api/protocol'

export type Convertible = Pick<Ingredient, 'densityGPerMl' | 'pieceWeightG' | 'unitWeights'>

export const MASS: Record<string, number> = { g: 1, kg: 1000, mg: 0.001 }
export const VOLUME_ML: Record<string, number> = { ml: 1, cl: 10, l: 1000 }
export const SPOON_ML: Record<string, number> = { el: 15, tl: 5, tasse: 250 }

export function gramsPerUnit(unit: string | null, entry: Convertible): number | null {
  // No unit means pieces, so an own "st" weight counts before pieceWeightG, as it does for "Stück".
  const key = unitKey(unit) || 'st'
  // `?? []`: a catalog cached offline before the backend had unit weights lacks the field.
  const own = (entry.unitWeights ?? []).find((w) => unitKey(w.unit) === key)
  if (own) return own.grams
  if (key in MASS) return MASS[key]
  const ml = VOLUME_ML[key] ?? SPOON_ML[key]
  if (ml !== undefined) return entry.densityGPerMl === null ? null : ml * entry.densityGPerMl
  if (key === 'st' || key === 'stange') return entry.pieceWeightG
  return null
}

export function toGrams(amount: number | null, unit: string | null, entry: Convertible): number | null {
  if (amount === null) return null
  const perUnit = gramsPerUnit(unit, entry)
  return perUnit === null ? null : amount * perUnit
}
