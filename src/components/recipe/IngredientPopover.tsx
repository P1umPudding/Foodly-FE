// The details of an ingredient (#514, #615): a tap, click or Enter on its quantity or its name opens the same popover
// with the unit's long form, conversions of the shown (scaled) amount, the nutrients of that amount (without one per
// 100 g) and the entry's synonyms. With none of them both stay plain text, and so does the name of free text. A plain
// postxl Popover on phones too: it is a short read-only note, not a panel with controls (docs/design.md §7).
import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { cn, Popover, PopoverContent, PopoverTrigger } from '@postxl/ui-components'
import { TagText } from '../TagText'
import { TriggerButton } from '../TriggerButton'
import { useTags } from '../../catalog/CatalogProvider'
import { conversions } from '../../glossary/convert'
import { toGrams } from '../../glossary/grams'
import { amountValue } from '../../api/views'
import { findAbbreviation, normalizeUnit } from '../../glossary/units'
import { plainTagText } from '../../lib/tagTokens'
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

type Line = {
  // As shown, with its prefix ("ca. 2").
  amountText: string
  // The scaled amount alone, what the conversions read.
  amount: string | null
  unit: string
  // As shown, may hold tag tokens.
  name: string
  // The catalog entry; without one the name is no trigger.
  entry?: Ingredient
}

function detailsOf({ amountText, amount, unit, entry }: Line) {
  const long = unit ? longForm(unit) : null
  // A prefix ("ca. 2") makes every conversion approximate.
  const converted = conversions(amount, unit || null, entry, amountText !== (amount ?? ''))
  const per100g = entry?.nutritionPer100g ?? null
  // toGrams, like the recipe's nutrition table, so both count the same lines; a range at its midpoint.
  const grams = entry && per100g ? toGrams(amountValue(amount), unit || null, entry) : null
  const forAmount = per100g && grams !== null ? nutrientLine(per100g, grams) : null
  const per100 = per100g ? nutrientLine(per100g) : null
  const synonyms = entry ? synonymsOf(entry) : []
  if (!long && converted.length === 0 && !per100 && synonyms.length === 0) return null
  return { long, converted, forAmount, per100, synonyms }
}

type Part = 'quantity' | 'name'
type Shared = Line & {
  details: ReturnType<typeof detailsOf>
  open: Part | null
  setOpen: (part: Part, open: boolean) => void
  // Whether the other trigger's popover has taken over, asked after a popover closed.
  isOtherOpen: (part: Part) => boolean
}
const Context = createContext<Shared | null>(null)

function useShared(): Shared {
  const shared = useContext(Context)
  if (!shared) throw new Error('used outside IngredientPopover')
  return shared
}

// Around both triggers, which sit in two table cells: renders nothing itself. One open state for the two, and the
// popover hangs at the one that was tapped.
export function IngredientPopover({ children, ...line }: Line & { children: ReactNode }) {
  const [open, setOpenPart] = useState<Part | null>(null)
  // Radix asks after the close, from a handler of an older render: only a ref knows the current part.
  const current = useRef<Part | null>(null)
  const setOpen = (part: Part, next: boolean) => {
    // A late close of the one popover must not close the other.
    if (!next && current.current !== part) return
    current.current = next ? part : null
    setOpenPart(current.current)
  }
  const isOtherOpen = (part: Part) => current.current !== null && current.current !== part
  return (
    <Context.Provider value={{ ...line, details: detailsOf(line), open, setOpen, isOtherOpen }}>
      {children}
    </Context.Provider>
  )
}

export function QuantityTrigger() {
  const { amountText, unit, details } = useShared()
  const quantity = (
    <>
      <TagText value={amountText} />
      {amountText && unit && ' '}
      {unit && <TagText value={unit} />}
    </>
  )
  if (!details || !(amountText || unit)) return quantity
  const label = quantityLabel(amountText, unit)
  return (
    <DetailsPopover
      part="quantity"
      label={details.long ? `${label} (${details.long})` : label}
      className="underline decoration-dotted underline-offset-2"
    >
      {quantity}
    </DetailsPopover>
  )
}

// The name looks like the text it is. `className` styles that text: a line-through around a button doesn't reach it.
export function NameTrigger({ className }: { className?: string }) {
  const { name, entry, details } = useShared()
  const { byId } = useTags()
  const text = <TagText value={name} />
  if (!details || !entry || name === '') return className ? <span className={className}>{text}</span> : text
  return (
    // inline-flex: a name over two lines keeps its first line level with the quantity.
    <DetailsPopover
      part="name"
      label={`${plainTagText(name, byId)}, Details`}
      className="inline-flex max-w-full text-left"
    >
      <span className={cn('min-w-0', className)}>{text}</span>
    </DetailsPopover>
  )
}

const quantityLabel = (amountText: string, unit: string) => [amountText, unit].filter(Boolean).join(' ')

function DetailsPopover({
  part,
  label,
  className,
  children,
}: {
  part: Part
  label: string
  className: string
  children: ReactNode
}) {
  const { open, setOpen } = useShared()
  return (
    <Popover open={open === part} onOpenChange={(next) => setOpen(part, next)}>
      <PopoverTrigger asChild>
        <TriggerButton
          variant="bare"
          aria-label={label}
          // The text alone is far below 40 px; on touch an invisible ::after widens the tap area (docs/design.md §7).
          className={cn(
            'relative cursor-pointer rounded-sm touch:after:absolute touch:after:-inset-x-2 touch:after:-inset-y-3',
            className,
          )}
        >
          {children}
        </TriggerButton>
      </PopoverTrigger>
      <Details part={part} />
    </Popover>
  )
}

function Details({ part }: { part: Part }) {
  const { amountText, unit, name, details, isOtherOpen } = useShared()
  const { byId } = useTags()
  if (!details) return null
  const { long, converted, forAmount, per100, synonyms } = details
  const label = quantityLabel(amountText, unit)
  return (
    <PopoverContent
      collisionPadding={8}
      align="start"
      aria-label={label || plainTagText(name, byId)}
      className="flex w-auto max-w-72 flex-col gap-2 text-sm"
      // iOS Safari and screen readers switch by a click alone: the focus going back to the old trigger would count as
      // a focus outside the new popover and close it at once.
      onCloseAutoFocus={(event) => {
        if (isOtherOpen(part)) event.preventDefault()
      }}
    >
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
  )
}
