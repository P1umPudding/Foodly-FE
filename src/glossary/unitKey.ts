// One key per unit, as the catalog's `unitWeights` store them (backend #12: trimmed, lower case, no trailing dot; glossary
// units by their short form, "pck", "bd", "st"). Recipes spell units freely, so "Päckchen", "Pck." and "Packungen" all
// become "pck", and "Scheiben" becomes "scheibe". The word lists serve unit matching only; they are not glossary units.
import { findAbbreviation, normalizeUnit } from './units'

const FORMS: Record<string, string[]> = {
  st: ['stück', 'stücke', 'stk', 'stck', 'st'],
  pck: ['packung', 'packungen', 'päckchen', 'pck', 'pckg', 'pkg', 'pkt', 'pack'],
  bd: ['bund', 'bunde', 'bündel', 'bündeln', 'bd'],
  ds: ['dose', 'dosen', 'ds'],
  pr: ['prise', 'prisen', 'pr'],
  zehe: ['zehe', 'zehen', 'knoblauchzehe', 'knoblauchzehen'],
  scheibe: ['scheibe', 'scheiben'],
  stange: ['stange', 'stangen', 'stg'],
  blatt: ['blatt', 'blätter'],
  spalte: ['spalte', 'spalten'],
  ring: ['ring', 'ringe'],
  kopf: ['kopf', 'köpfe'],
  knolle: ['knolle', 'knollen'],
  zweig: ['zweig', 'zweige'],
  stiel: ['stiel', 'stiele'],
  würfel: ['würfel'],
  glas: ['glas', 'gläser'],
  becher: ['becher'],
  flasche: ['flasche', 'flaschen', 'fl'],
  fläschchen: ['fläschchen'],
  schale: ['schale', 'schalen'],
  netz: ['netz', 'netze'],
  beutel: ['beutel'],
  tafel: ['tafel', 'tafeln'],
  tasse: ['tasse', 'tassen'],
  kugel: ['kugel', 'kugeln'],
  rolle: ['rolle', 'rollen'],
  topf: ['topf', 'töpfe'],
  spritzer: ['spritzer'],
  handvoll: ['handvoll'],
}
const BY_FORM = new Map(Object.entries(FORMS).flatMap(([key, forms]) => forms.map((form) => [form, key] as const)))

// '' for no unit.
export function unitKey(unit: string | null | undefined): string {
  const normal = normalizeUnit(unit ?? '')
  if (normal === '') return ''
  const known = BY_FORM.get(normal)
  if (known) return known
  const abbr = findAbbreviation(normal)?.abbr
  return abbr ? normalizeUnit(abbr) : normal
}
