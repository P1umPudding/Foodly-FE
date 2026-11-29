// Abbreviations and quantity conversions for the glossary page (#350). Static JSON for now: a placeholder until the
// backend has a catalog (follow-up #379). The quantity table is in its own module so only the lazy page loads it.
import ABBREVIATIONS from './abbreviations.json'
import type { Recipe } from '../api/protocol'

export type Abbreviation = { abbr: string; long: string; aliases: string[] }

// Units are free text: "EL", "El.", "el" and "Esslöffel" are the same unit.
export function normalizeUnit(unit: string): string {
  return unit.trim().toLowerCase().replace(/\.$/, '')
}

const BY_FORM = new Map<string, Abbreviation>()
for (const a of ABBREVIATIONS as Abbreviation[]) {
  for (const form of [a.abbr, a.long, ...a.aliases]) BY_FORM.set(normalizeUnit(form), a)
}

export const ALL_ABBREVIATIONS = ABBREVIATIONS as Abbreviation[]

export function findAbbreviation(unit: string | null | undefined): Abbreviation | undefined {
  return unit ? BY_FORM.get(normalizeUnit(unit)) : undefined
}

export function unitsOf(recipe: Pick<Recipe, 'sections'>): string[] {
  return (recipe.sections ?? []).flatMap((s) => (s.ingredients ?? []).map((i) => i.unit)).filter(Boolean) as string[]
}

// The glossary entries for the given units, in glossary order; units without an entry are left out.
export function abbreviationsFor(units: Array<string | null>): Abbreviation[] {
  const found = new Set(units.map(findAbbreviation).filter(Boolean))
  return ALL_ABBREVIATIONS.filter((a) => found.has(a))
}
