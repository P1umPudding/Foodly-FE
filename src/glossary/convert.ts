// What the quantity popover (#514) shows: the scaled amount in other units. General conversions (g ↔ kg ↔ mg,
// ml ↔ l ↔ cl, EL 15 ml, TL 5 ml, Tasse 250 ml) are exact; volume ↔ weight and pieces → weight go through the catalog
// entry (#532) and are approximations ("≈"). Only readable values are kept, at most four: exact ones first, then the
// same kind (volume, weight), then the nearest unit.
import { MASS, SPOON_ML, VOLUME_ML, gramsPerUnit, type Convertible } from './grams'
import { unitKey } from './unitKey'
import { amountValues } from '../api/views'

const MAX_CONVERSIONS = 4

type Dimension = 'mass' | 'volume'
type Target = {
  key: string
  dimension: Dimension
  // In g or ml; 1 ml counts as 1 g only for the order ("nearest unit first").
  size: number
  // The readable range, max exclusive: no "0,002 kg", no "66 EL".
  min: number
  max: number
  round: (value: number) => number
  number: (rounded: number) => string
  label: (rounded: number) => string
}

// Fixed German notation like views.ts (no Intl).
const german = (n: number) => String(n).replace('.', ',')
// g, ml, mg, cl: whole numbers, below 10 one decimal.
const metric = (value: number) => (value < 10 ? Math.round(value * 10) / 10 : Math.round(value))
// kg and l: two decimals at most ("0,5 kg", "1,25 l").
const large = (value: number) => Math.round(value * 100) / 100
// Spoons and cups in quarters: "1½ EL", "¾ Tasse".
const quarter = (value: number) => Math.round(value * 4) / 4
const QUARTERS = ['', '¼', '½', '¾']
function quarters(rounded: number): string {
  const whole = Math.floor(rounded)
  return `${whole === 0 ? '' : whole}${QUARTERS[(rounded - whole) * 4]}`
}

const decimal = { number: german }
const fixed = (label: string) => () => label
const TARGETS: Target[] = [
  { key: 'mg', dimension: 'mass', size: MASS.mg, min: 1, max: 1000, round: metric, ...decimal, label: fixed('mg') },
  { key: 'g', dimension: 'mass', size: MASS.g, min: 1, max: 5000, round: metric, ...decimal, label: fixed('g') },
  {
    key: 'kg',
    dimension: 'mass',
    size: MASS.kg,
    min: 0.25,
    max: Infinity,
    round: large,
    ...decimal,
    label: fixed('kg'),
  },
  {
    key: 'ml',
    dimension: 'volume',
    size: VOLUME_ML.ml,
    min: 1,
    max: 5000,
    round: metric,
    ...decimal,
    label: fixed('ml'),
  },
  {
    key: 'cl',
    dimension: 'volume',
    size: VOLUME_ML.cl,
    min: 1,
    max: 100,
    round: metric,
    ...decimal,
    label: fixed('cl'),
  },
  {
    key: 'l',
    dimension: 'volume',
    size: VOLUME_ML.l,
    min: 0.25,
    max: Infinity,
    round: large,
    ...decimal,
    label: fixed('l'),
  },
  {
    key: 'tl',
    dimension: 'volume',
    size: SPOON_ML.tl,
    min: 0.25,
    max: 4,
    round: quarter,
    number: quarters,
    label: fixed('TL'),
  },
  {
    key: 'el',
    dimension: 'volume',
    size: SPOON_ML.el,
    min: 0.5,
    max: 8.25,
    round: quarter,
    number: quarters,
    label: fixed('EL'),
  },
  {
    key: 'tasse',
    dimension: 'volume',
    size: SPOON_ML.tasse,
    min: 0.25,
    max: 8.25,
    round: quarter,
    number: quarters,
    label: (rounded) => (rounded > 1 ? 'Tassen' : 'Tasse'),
  },
]

function dimensionOf(key: string): Dimension | null {
  if (key in MASS) return 'mass'
  if (key in VOLUME_ML || key in SPOON_ML) return 'volume'
  return null
}

function sizeOf(key: string): number | undefined {
  return MASS[key] ?? VOLUME_ML[key] ?? SPOON_ML[key]
}

// The catalog's density, or one derived from an own weight for EL, TL or Tasse ("1 EL Zucker = 12 g").
function densityOf(entry: Convertible): number | null {
  if (entry.densityGPerMl !== null) return entry.densityGPerMl
  for (const w of entry.unitWeights ?? []) {
    const ml = SPOON_ML[unitKey(w.unit)]
    if (ml !== undefined) return w.grams / ml
  }
  return null
}

// gramsPerUnit (#550), plus the derived density for volume units the entry has no own weight or density for.
function gramsPer(unit: string | null, entry: Convertible): number | null {
  const own = gramsPerUnit(unit, entry)
  if (own !== null) return own
  const key = unitKey(unit)
  const ml = VOLUME_ML[key] ?? SPOON_ML[key]
  const density = densityOf(entry)
  return ml !== undefined && density !== null ? ml * density : null
}

// `amount` is the shown, already scaled amount; a range converts at both ends ("2–3 EL" → "30–45 ml"). Pieces and
// other units ("Zehe", "Bund", no unit) only convert to weight, and only through the catalog. `approximate` marks every
// value, for an amount that is itself one ("ca. 2").
export function conversions(
  amount: string | null,
  unit: string | null,
  entry?: Convertible,
  approximate = false,
): string[] {
  const values = amountValues(amount)
  if (!values) return []
  const source = unitKey(unit)
  const dimension = dimensionOf(source)
  const perUnit = entry ? gramsPer(unit, entry) : null
  const sourceSize = sizeOf(source) ?? perUnit
  if (sourceSize == null) return []

  const found: { text: string; approx: boolean; cross: boolean; distance: number }[] = []
  for (const target of TARGETS) {
    if (target.key === source) continue
    // Centilitres only for what is already measured in litres: "3 cl" for two spoons of sugar reads oddly.
    if (target.key === 'cl' && !(source in VOLUME_ML)) continue
    let converted: number[]
    let approx: boolean
    if (dimension === target.dimension) {
      converted = values.map((v) => (v * sizeOf(source)!) / target.size)
      approx = approximate
    } else {
      // No "Zehe → ml": pieces only become weight.
      if (!entry || perUnit === null || (dimension === null && target.dimension === 'volume')) continue
      const targetGrams = gramsPer(target.key, entry)
      if (targetGrams === null) continue
      converted = values.map((v) => (v * perUnit) / targetGrams)
      approx = true
    }
    const rounded = converted.map(target.round)
    // The maximum after rounding too: 3,9 TL must not show as "4 TL" when TL stops below 4.
    if (converted.some((v) => v < target.min) || rounded.some((r) => r < target.min || r >= target.max)) continue
    // Any rounding ("100 ml" → "6¾ EL") makes an exact conversion an approximation.
    if (rounded.some((r, i) => Math.abs(r - converted[i]) > converted[i] * 1e-9)) approx = true
    const [from, to] = [rounded[0], rounded[rounded.length - 1]]
    const number = from === to ? target.number(from) : `${target.number(from)}–${target.number(to)}`
    const text = `${number} ${target.label(to)}`
    const distance = Math.abs(Math.log(target.size / sourceSize))
    found.push({ text: approx ? `≈ ${text}` : text, approx, cross: dimension !== target.dimension, distance })
  }
  return found
    .sort((a, b) => Number(a.approx) - Number(b.approx) || Number(a.cross) - Number(b.cross) || a.distance - b.distance)
    .slice(0, MAX_CONVERSIONS)
    .map((c) => c.text)
}
