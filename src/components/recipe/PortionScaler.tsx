import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button, Input, cn } from '@postxl/ui-components'
import { hasTagSymbol } from '../../api/tags'
import { hasPortions } from '../../api/views'
import { useTags } from '../../catalog/CatalogProvider'
import { clampSize, formatSize, parseSizeInput, round2, sizeLimits, stepFactor, stepServings } from '../../cook/size'
import { tokenTag } from '../../lib/tagTokens'
import { TagText } from '../TagText'

// The size stepper in the detail action row: [−] value label [+]. Two modes:
//   • portions-mode (sizeNumber > 0, see hasPortions): the box is the desired portion count and
//     factor = desired / sizeNumber.
//   • multiplier-mode (otherwise): the box is the × factor itself, marked with a leading "×".
// Any decimal within the limits of src/cook/size.ts can be typed (#633), the same ones the URL accepts, so every value
// set here survives a reload; the steppers go in useful steps.
// The factor lives in the URL (RecipeDetail). The box buffers the text in `draft` and commits on blur/Enter;
// afterwards it always shows the applied value again, even when the factor didn't change (#71). Steppers are our
// own — the app hides native number spinners globally (styles.css).
export function PortionScaler({
  factor,
  onChange,
  sizeNumber,
  sizeText,
  sizeNote = null,
  noteBelow = false,
}: {
  factor: number
  onChange: (factor: number) => void
  sizeNumber: number | null
  sizeText: string | null
  sizeNote?: string | null
  noteBelow?: boolean
}) {
  const portions = hasPortions(sizeNumber)
  const base = portions && sizeNumber !== null ? sizeNumber : 1
  // Old bases can have more than two places. Steps and typed values meet the rounded one, as the box shows it.
  const shownBase = round2(base)
  const current = round2(portions ? factor * base : factor)
  // A pending edit is dropped once the applied value changes from outside
  // (steppers, reset), so a later blur can't overwrite that change and stepping
  // back doesn't revive it.
  const [draft, setDraft] = useState<{ typed: string; over: number } | null>(null)
  if (draft && draft.over !== current) setDraft(null)

  // Map a box value back to a factor: portions divide by the base, the
  // multiplier is the factor itself.
  const apply = (value: number) => onChange(!portions ? value : value === shownBase ? 1 : value / base)
  // Commit (blur/Enter): empty, text or ≤ 0 → back to the shown value, so the factor never becomes 0 or NaN (both would
  // show as amounts). A value that rounds to the shown one is ignored, so 4.001 doesn't quietly rescale.
  const finishEdit = () => {
    const typed = draft && parseSizeInput(draft.typed)
    setDraft(null)
    if (typed === null) return
    const size = clampSize(typed, sizeNumber)
    if (size !== current) apply(size)
  }
  const up = portions ? stepServings(current, 1, shownBase) : stepFactor(current, 1)
  const down = portions ? stepServings(current, -1, shownBase) : stepFactor(current, -1)
  const canIncrement = up > current && up <= sizeLimits(sizeNumber).max
  const canDecrement = down < current

  // Outlined 30 px buttons on the card surface (mockup `.btn sm icon`); phones get 40 px tap targets (design.md §7).
  const stepperClass = 'bg-card phone:size-10 dark:bg-card'

  const minus = (
    <Button
      type="button"
      variant="outline"
      size="iconSm"
      onClick={() => apply(down)}
      disabled={!canDecrement}
      aria-label="Weniger"
      className={stepperClass}
    >
      <Minus className="size-4" />
    </Button>
  )

  const plus = (
    <Button
      type="button"
      variant="outline"
      size="iconSm"
      onClick={() => apply(up)}
      disabled={!canIncrement}
      aria-label="Mehr"
      className={stepperClass}
    >
      <Plus className="size-4" />
    </Button>
  )

  const shown = draft ? draft.typed : formatSize(current)
  const input = (
    <Input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      maxLength={8}
      value={shown}
      onChange={(event) => setDraft({ typed: event.target.value, over: current })}
      onBlur={finishEdit}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return
        // In a form (the shopping list's dialog) Enter confirms the size and doesn't send yet.
        event.preventDefault()
        finishEdit()
      }}
      aria-label={portions ? 'Portionen' : 'Mengen-Faktor'}
      // „12,25“ needs more room than whole counts.
      wrapperClassName={cn('w-10 shrink-0', shown.length > 4 && 'w-13', shown.length > 5 && 'w-15')}
      // Outline + shadow only on hover; the border width stays put (transparent → visible) so nothing shifts. Focus
      // still shows its ring. Input ships a `md:text-sm` that would shrink the value on desktop; override at the same
      // breakpoint. bg-transparent so the field matches the card (the lib otherwise leaves dark:bg-input/30 on it).
      className="border-transparent bg-transparent px-0.5 text-center text-base font-bold tabular-nums shadow-none transition-[color,box-shadow] hover:border-input hover:shadow-xs md:text-base dark:bg-transparent"
    />
  )

  const note = portions && sizeNote ? sizeNote : null
  // „4 · 1 Auflaufform“ would leave open what the 4 counts.
  const label = sizeText ?? (note ? 'Portionen' : null)

  const stepper = (
    // A long size text truncates instead of pushing „Kochen“ into the next line: capped on desktop (narrow
    // windows included), and on phones the stepper takes just the room left beside „Kochen“ (flex-1, zero basis).
    <div
      className={cn(
        'inline-flex min-w-0 items-center gap-2.5 phone:flex-1 phone:basis-0',
        // Beside the note, the note truncates first.
        note && !noteBelow && 'shrink-0 phone:shrink',
      )}
    >
      {minus}
      <span className="inline-flex min-w-0 items-center gap-1 text-base">
        {!portions && <span className="font-bold">×</span>}
        {input}
        {label && (
          <span className={cn('max-w-36 min-w-0 truncate phone:max-w-none', !portions && 'text-muted-foreground')}>
            {portions ? <PortionLabel value={label} count={current} /> : <TagText value={label} size="md" />}
          </span>
        )}
      </span>
      {plus}
    </div>
  )
  if (!note) return stepper

  // What the portions fit (#635): beside the stepper, on phones in a line of its own below the row it stands in.
  return (
    <div className={noteBelow ? 'flex flex-col gap-1.5' : 'flex min-w-0 items-center gap-2 phone:contents'}>
      {stepper}
      <span
        className={cn(
          'min-w-0 truncate text-base text-muted-foreground',
          !noteBelow && 'phone:order-last phone:basis-full',
        )}
      >
        <span className={noteBelow ? 'sr-only' : 'phone:sr-only'}>· </span>
        <TagText value={note} size="md" />
      </span>
    </div>
  )
}

const PORTION = '(\\{!?Portion(?:en)?\\}|Portion(?:en)?)'
// The unit is the label's first word („Portionen à 200 g“) or its last („vegane Portionen“), but not in „Blech für 4
// Portionen“ or „Kekse, 3 pro Portion“.
const UNIT_FIRST = new RegExp(`^()${PORTION}(?=$|[\\s,])`)
const UNIT_LAST = new RegExp(`^((?:(?!\\d|\\bpro\\b).)*\\s)${PORTION}$`)

// „1 Portion“, „2,5 Portionen“ (#635), whichever of the two the recipe says. A tag shown as its symbol stays.
function PortionLabel({ value, count }: { value: string; count: number }) {
  const { byId } = useTags()
  const withUnit = (text: string, before: string, unit: string) => {
    const tag = unit.startsWith('{') && !unit.startsWith('{!') ? tokenTag(unit.slice(1, -1), byId) : null
    return tag && hasTagSymbol(tag.tag) ? text : before + (count === 1 ? 'Portion' : 'Portionen')
  }
  const label = value.trim()
  return <TagText value={label.replace(UNIT_FIRST.test(label) ? UNIT_FIRST : UNIT_LAST, withUnit)} size="md" />
}
