// Amount and unit of an ingredient (#514, replaces the unit tooltip of #350): a tap, click or Enter opens a popover with
// the unit's long form, conversions of the shown (scaled) amount, the nutrients of that amount and the entry's
// synonyms. With none of them it stays plain text. A plain postxl Popover on phones too: it is a short read-only note,
// not a panel with controls (docs/design.md §7).
import { Popover, PopoverContent, PopoverTrigger } from '@postxl/ui-components'
import { TagText } from '../TagText'
import { TriggerButton } from '../TriggerButton'
import { conversions } from '../../glossary/convert'
import { toGrams } from '../../glossary/grams'
import { amountValue } from '../../api/views'
import { findAbbreviation, normalizeUnit } from '../../glossary/units'
import { nutrientLine } from '../../nutrition/compute'
import type { Ingredient } from '../../api/protocol'

const MAX_SYNONYMS = 4

function longForm(unit: string): string | null {
  const entry = findAbbreviation(unit)
  // Already written out ("Prise"): the long form would only repeat it.
  return entry && normalizeUnit(unit) !== normalizeUnit(entry.long) ? entry.long : null
}

function synonymsOf(entry: Ingredient): string[] {
  const own = new Set([entry.name, entry.plural].filter(Boolean).map((form) => form!.toLowerCase()))
  const seen = new Set<string>()
  return (entry.aliases ?? [])
    .filter((alias) => {
      const key = alias.trim().toLowerCase()
      if (key === '' || own.has(key) || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, MAX_SYNONYMS)
}

export function QuantityPopover({
  amountText,
  amount,
  unit,
  entry,
}: {
  // As shown, with its prefix ("ca. 2").
  amountText: string
  // The scaled amount alone, what the conversions read.
  amount: string | null
  unit: string
  entry?: Ingredient
}) {
  const long = unit ? longForm(unit) : null
  // A prefix ("ca. 2") makes every conversion approximate.
  const converted = conversions(amount, unit || null, entry, amountText !== (amount ?? ''))
  const per100g = entry?.nutritionPer100g ?? null
  // toGrams, like the recipe's nutrition table, so both count the same lines; a range at its midpoint.
  const grams = entry && per100g ? toGrams(amountValue(amount), unit || null, entry) : null
  const forAmount = per100g && grams !== null ? nutrientLine(per100g, grams) : null
  const per100 = per100g ? nutrientLine(per100g) : null
  const synonyms = entry ? synonymsOf(entry) : []

  const quantity = (
    <>
      <TagText value={amountText} />
      {amountText && unit && ' '}
      {unit && <TagText value={unit} />}
    </>
  )
  if (!long && converted.length === 0 && !per100 && synonyms.length === 0) return quantity

  const label = [amountText, unit].filter(Boolean).join(' ')
  return (
    <Popover>
      <PopoverTrigger asChild>
        <TriggerButton
          variant="bare"
          aria-label={long ? `${label} (${long})` : label}
          // The text alone is far below 40 px; on touch an invisible ::after widens the tap area (docs/design.md §7).
          className="relative cursor-pointer rounded-sm underline decoration-dotted underline-offset-2 touch:after:absolute touch:after:-inset-x-2 touch:after:-inset-y-3"
        >
          {quantity}
        </TriggerButton>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={label} className="flex w-auto max-w-72 flex-col gap-2 text-sm">
        {long && <p className="font-medium">{long}</p>}
        {converted.length > 0 && (
          <ul aria-label="Umrechnungen" className="tabular-nums">
            {converted.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        )}
        {per100 && (
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              {forAmount ? `Nährwerte für ${label} (geschätzt)` : 'Nährwerte (geschätzt)'}
            </p>
            {forAmount && <p className="tabular-nums">{forAmount}</p>}
            <p className="text-xs text-muted-foreground tabular-nums">pro 100 g: {per100}</p>
          </div>
        )}
        {synonyms.length > 0 && <p className="text-muted-foreground">auch: {synonyms.join(', ')}</p>}
      </PopoverContent>
    </Popover>
  )
}
