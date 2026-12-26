// One slot's name, icon, colour, rough time and standard servings (#848, #850), inside „Slots verwalten“ in place of the list. Callers key it per opening.
import { useId, useRef, useState, type FormEvent } from 'react'
import { Alert, AlertDescription, Button, Input, Label, RadioGroup, Spinner, toast } from '@postxl/ui-components'
import { ChevronDown } from 'lucide-react'
import { ApiError, foodly } from '../../api'
import { MEAL_SLOTS_MAX, MEAL_SLOT_NAME_MAX } from '../../api/mealPlan'
import type { MealSlot, MealSlotPatch } from '../../api/protocol'
import { formatSize, parseSizeInput, round2 } from '../../cook/size'
import { useFocusOnMount } from '../../hooks/useFocusOnOpen'
import { useStillOpen } from '../../hooks/useStillOpen'
import { SUGGESTED_COLORS, SUGGESTED_COLOR_NAMES, firstFreeColor } from '../../lib/categoryColor'
import { errorMessage } from '../../lib/errorMessage'
import type { PlanTarget } from '../../planner/urlState'
import { ColorSwatch } from '../category/CategoryColorPicker'
import { IconPicker } from '../tags/IconPicker'
import { TriggerButton } from '../TriggerButton'
import { SlotIcon } from './SlotLabel'

const NEW_ICON = 'lucide:utensils'
export const TOO_MANY = `Ein Plan hat höchstens ${MEAL_SLOTS_MAX} Slots.`
const NAME_TAKEN = 'In diesem Plan gibt es schon einen Slot mit diesem Namen.'

function saveError(err: unknown): string {
  const code = err instanceof ApiError ? err.code : undefined
  if (code === 'SLOT_NAME_TAKEN') return NAME_TAKEN
  if (code === 'TOO_MANY_SLOTS') return TOO_MANY
  return errorMessage(err, 'Speichern fehlgeschlagen')
}

const SERVINGS_MAX = 9999.99
// null: none.
function parseServings(text: string): number | null | 'invalid' {
  if (text.trim() === '') return null
  const servings = round2(parseSizeInput(text) ?? 0)
  return servings > 0 && servings <= SERVINGS_MAX ? servings : 'invalid'
}

export function SlotForm({
  slot,
  plan,
  planSlots,
  offline,
  send,
  onPendingChange,
  onSaved,
  onConflict,
  onGone,
  onCancel,
}: {
  /** null: a new one. */
  slot: MealSlot | null
  plan: PlanTarget
  planSlots: MealSlot[]
  offline: boolean
  /** Behind the changes still under way (useMealSlots). */
  send: <T>(request: () => Promise<T>) => Promise<T>
  onPendingChange: (pending: boolean) => void
  onSaved: (slot: MealSlot) => void
  /** Another member's slot is in the way, maybe one the list doesn't show yet. */
  onConflict: () => void
  /** The server no longer knows the slot. */
  onGone: () => void
  onCancel: () => void
}) {
  const id = useId()
  const [name, setName] = useState(slot?.name ?? '')
  const [icon, setIcon] = useState(slot?.icon ?? NEW_ICON)
  const [color, setColor] = useState(
    () =>
      slot?.color ??
      firstFreeColor(planSlots.map((s) => ({ ...s, order: s.position, colorLight: null, colorDark: null }))),
  )
  const [time, setTime] = useState(slot?.time ?? '')
  const [servingsText, setServingsText] = useState(slot?.defaultServings ? formatSize(slot.defaultServings) : '')
  const servings = parseServings(servingsText)
  // Not while typing: „0“ is on the way to „0,5“.
  const [servingsLeft, setServingsLeft] = useState(false)
  const servingsWrong = servingsLeft && servings === 'invalid'
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)
  const stillOpen = useStillOpen(true)
  const formRef = useRef<HTMLFormElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const servingsRef = useRef<HTMLInputElement>(null)
  useFocusOnMount(nameRef, formRef)
  const trimmed = name.trim()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (trimmed === '' || offline || inFlight.current) return
    if (servings === 'invalid') {
      setServingsLeft(true)
      return servingsRef.current?.focus()
    }
    // Only what changed, so another member's edit of the rest stays.
    const patch: MealSlotPatch = {
      ...(trimmed !== slot?.name && { name: trimmed }),
      ...(icon !== slot?.icon && { icon }),
      ...(color !== slot?.color && { color }),
      ...((time || null) !== (slot?.time ?? null) && { time: time || null }),
      ...(servings !== (slot?.defaultServings ?? null) && { defaultServings: servings }),
    }
    if (slot && Object.keys(patch).length === 0) return onCancel()
    inFlight.current = true
    setPending(true)
    onPendingChange(true)
    setError(null)
    try {
      onSaved(
        await send(() =>
          slot
            ? foodly.mealPlan.slots.update(slot.id, patch)
            : foodly.mealPlan.slots.create({
                ...(plan !== 'me' && { groupId: plan }),
                ...patch,
                name: trimmed,
                icon,
                color,
              }),
        ),
      )
    } catch (err) {
      if (slot && err instanceof ApiError && err.status === 404) onGone()
      else {
        if (err instanceof ApiError && err.status === 409) onConflict()
        const message = saveError(err)
        if (!stillOpen.current) toast.error(`„${trimmed}“ wurde nicht gespeichert: ${message}`)
        setError(message)
      }
    } finally {
      inFlight.current = false
      setPending(false)
      onPendingChange(false)
    }
  }

  return (
    <form
      ref={formRef}
      tabIndex={-1}
      onSubmit={(e) => void submit(e)}
      className="flex flex-col gap-4 outline-none"
      aria-label={slot ? 'Slot bearbeiten' : 'Slot hinzufügen'}
    >
      <div className="flex items-end gap-2">
        <IconPicker
          required
          // The form sits in a dialog.
          modal
          current={icon}
          onPick={(ref) => ref && setIcon(ref)}
          trigger={
            <TriggerButton
              type="button"
              variant="outline"
              className="h-9 shrink-0 gap-1 px-2.5 has-[>svg]:px-2.5 touch:h-10"
              aria-label="Symbol wählen"
            >
              <SlotIcon look={{ icon, color }} className="size-5" />
              <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
            </TriggerButton>
          }
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Label htmlFor={`${id}-name`} className="text-xs font-normal text-muted-foreground">
            Name
          </Label>
          <Input
            ref={nameRef}
            id={`${id}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={MEAL_SLOT_NAME_MAX}
            required
            autoComplete="off"
            aria-describedby={offline ? `${id}-offline` : undefined}
            className="touch:h-10"
          />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span id={`${id}-color`} className="text-xs text-muted-foreground">
          Farbe
        </span>
        <RadioGroup
          aria-labelledby={`${id}-color`}
          // Radix moves linearly, not by grid row; horizontal keeps Up/Down from pretending otherwise.
          orientation="horizontal"
          value={color}
          onValueChange={setColor}
          className="flex flex-wrap gap-2"
        >
          {SUGGESTED_COLORS.map((c, i) => (
            <ColorSwatch key={c} color={c} label={SUGGESTED_COLOR_NAMES[i]} />
          ))}
        </RadioGroup>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="grid grid-cols-2 gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={`${id}-time`} className="text-xs font-normal text-muted-foreground">
              Ungefähre Uhrzeit
            </Label>
            <Input
              type="time"
              id={`${id}-time`}
              value={time}
              onChange={(e) => setTime(e.target.value)}
              aria-describedby={`${id}-optional`}
              className="touch:h-10"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={`${id}-servings`} className="text-xs font-normal text-muted-foreground">
              Standard-Portionen
            </Label>
            <Input
              ref={servingsRef}
              id={`${id}-servings`}
              inputMode="decimal"
              autoComplete="off"
              maxLength={8}
              placeholder="wie im Rezept"
              value={servingsText}
              onChange={(e) => {
                setServingsText(e.target.value)
                setServingsLeft(false)
              }}
              onBlur={() => setServingsLeft(true)}
              aria-invalid={servingsWrong || undefined}
              aria-describedby={servingsWrong ? `${id}-servings-error` : `${id}-optional`}
              className="touch:h-10"
            />
          </div>
        </div>
        {servingsWrong && (
          <p id={`${id}-servings-error`} role="alert" className="text-sm text-destructive">
            Gib bei den Portionen eine Zahl ein, z. B. 2.
          </p>
        )}
        <p id={`${id}-optional`} className="text-xs text-muted-foreground">
          Beides ist freiwillig. Eine neue Uhrzeit rückt den Slot einmal an die passende Stelle.
        </p>
      </div>
      {offline && (
        <p id={`${id}-offline`} className="text-sm text-muted-foreground">
          Speichern ist offline nicht möglich.
        </p>
      )}
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="touch:h-10" disabled={pending} onClick={onCancel}>
          Abbrechen
        </Button>
        {/* aria-disabled instead of disabled keeps the focus on the button while saving or offline. */}
        <Button
          type="submit"
          disabled={trimmed === ''}
          aria-disabled={pending || offline || undefined}
          aria-describedby={offline ? `${id}-offline` : undefined}
          className="gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          {pending && <Spinner className="size-4" />}
          Speichern
        </Button>
      </div>
    </form>
  )
}
