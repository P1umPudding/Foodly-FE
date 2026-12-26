// Deletes a slot (#849), inside „Slots verwalten“ in place of the list. One with entries needs a choice first: into
// another slot (preset) or out of the plan.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import {
  Alert,
  AlertDescription,
  Button,
  Label,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  toast,
} from '@postxl/ui-components'
import { ApiError, foodly } from '../../api'
import type { MealSlot, MealSlotRemoval } from '../../api/protocol'
import { useStillOpen } from '../../hooks/useStillOpen'
import { errorMessage } from '../../lib/errorMessage'
import { SlotLabel } from './SlotLabel'

export const LAST_SLOT = 'Ein Plan braucht mindestens einen Slot.'
const NOW_FILLED = 'Inzwischen sind Einträge in diesem Slot. Was soll mit ihnen passieren?'
const TARGET_GONE = 'Den gewählten Slot gibt es nicht mehr. Bitte wähle einen anderen.'
const NO_TARGET = 'Bitte wähle einen Slot für die Einträge.'

function deleteError(err: unknown): string {
  const code = err instanceof ApiError ? err.code : undefined
  if (code === 'SLOT_NOT_EMPTY') return NOW_FILLED
  if (code === 'SLOT_NOT_IN_PLAN') return TARGET_GONE
  if (code === 'LAST_SLOT') return LAST_SLOT
  return errorMessage(err, 'Löschen fehlgeschlagen')
}

const countText = (n: number) =>
  n === 1 ? 'ist 1 Eintrag (vergangene zählen mit)' : `sind ${n.toLocaleString('de-DE')} Einträge (auch vergangene)`

export function SlotDelete({
  slot,
  planSlots,
  offline,
  send,
  onPendingChange,
  onDeleted,
  onStale,
  onGone,
  onCancel,
}: {
  slot: MealSlot
  planSlots: MealSlot[]
  offline: boolean
  /** Behind the changes still under way (useMealSlots). */
  send: <T>(request: () => Promise<T>) => Promise<T>
  onPendingChange: (pending: boolean) => void
  onDeleted: () => void
  /** The slots shown are not the server's: load them again. */
  onStale: () => void
  /** The server no longer knows the slot. */
  onGone: () => void
  onCancel: () => void
}) {
  const id = useId()
  const others = planSlots.filter((s) => s.id !== slot.id)
  const [choice, setChoice] = useState<'move' | 'remove'>('move')
  // Target and question stay as they were when the form opened: the slots load again underneath, and that must not change
  // what the button does. Preset: the slot before it, else the one after.
  const [targetId, setTargetId] = useState(
    () => others[Math.max(0, planSlots.findIndex((s) => s.id === slot.id) - 1)]?.id,
  )
  // undefined: gone meanwhile, so another one has to be chosen.
  const target = others.find((s) => s.id === targetId)
  // Entries that came later are the server's to find: SLOT_NOT_EMPTY then asks.
  const [filled, setFilled] = useState(slot.entryCount > 0)
  const isLast = others.length === 0
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  const stillOpen = useStillOpen(true)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    formRef.current?.focus({ preventScroll: true })
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (offline || inFlight.current || isLast) return
    if (filled && choice === 'move' && !target) return setError(NO_TARGET)
    const removal: MealSlotRemoval | undefined = !filled
      ? undefined
      : choice === 'move' && target
        ? { moveTo: target.id }
        : { entries: 'delete' }
    inFlight.current = true
    setPending(true)
    onPendingChange(true)
    setError(null)
    try {
      await send(() => foodly.mealPlan.slots.remove(slot.id, removal))
      onDeleted()
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) onGone()
      else {
        if (err instanceof ApiError && err.code === 'SLOT_NOT_EMPTY') setFilled(true)
        if (err instanceof ApiError && err.code) onStale()
        const message = deleteError(err)
        if (!stillOpen.current) toast.error(`„${slot.name}“ wurde nicht gelöscht: ${message}`)
        setError(message)
      }
    } finally {
      inFlight.current = false
      setPending(false)
      onPendingChange(false)
    }
  }

  const row = 'flex min-h-8 items-center gap-2.5 touch:min-h-10'
  const label = 'flex-1 cursor-pointer text-sm leading-snug font-normal'
  return (
    <form
      ref={formRef}
      tabIndex={-1}
      aria-label="Slot löschen"
      aria-describedby={`${id}-text`}
      onSubmit={(e) => void submit(e)}
      className="flex flex-col gap-4 outline-none"
    >
      <p id={`${id}-text`} className="text-sm">
        {isLast
          ? LAST_SLOT
          : !filled
            ? `„${slot.name}“ ist leer und wird aus dem Plan gelöscht.`
            : slot.entryCount > 0
              ? `In „${slot.name}“ ${countText(slot.entryCount)}.`
              : `In „${slot.name}“ sind Einträge.`}
      </p>
      {filled && !isLast && (
        <RadioGroup
          aria-label="Was passiert mit den Einträgen?"
          value={choice}
          onValueChange={(v) => {
            setChoice(v as typeof choice)
            setError(null)
          }}
          className="flex flex-col gap-1"
        >
          <div className={row}>
            <RadioGroupItem value="move" id={`${id}-move`} />
            <Label htmlFor={`${id}-move`} className={label}>
              In anderen Slot verschieben
            </Label>
          </div>
          {choice === 'move' && (
            <Select
              value={target ? String(target.id) : ''}
              onValueChange={(v) => {
                if (!v) return
                setTargetId(Number(v))
                setError(null)
              }}
            >
              <SelectTrigger aria-label="Verschieben nach" className="mb-1 ml-6.5 w-auto text-left touch:h-10">
                <SelectValue placeholder="Slot wählen" />
              </SelectTrigger>
              <SelectContent>
                {others.map((s) => (
                  <SelectItem key={s.id} value={String(s.id)} className="touch:min-h-10">
                    <SlotLabel name={s.name} look={s} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className={row}>
            <RadioGroupItem value="remove" id={`${id}-remove`} />
            <Label htmlFor={`${id}-remove`} className={`${label} text-destructive`}>
              Einträge aus dem Plan entfernen
            </Label>
          </div>
        </RadioGroup>
      )}
      {offline && (
        <p id={`${id}-offline`} className="text-sm text-muted-foreground">
          Löschen ist offline nicht möglich.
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
        {/* aria-disabled instead of disabled keeps the focus on the button while deleting or offline. */}
        <Button
          type="submit"
          variant={filled && choice === 'move' ? 'default' : 'destructive'}
          aria-disabled={pending || offline || isLast || undefined}
          aria-describedby={offline ? `${id}-offline` : isLast ? `${id}-text` : undefined}
          className="gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          {pending && <Spinner className="size-4" />}
          {!filled ? 'Löschen' : choice === 'move' ? 'Verschieben und löschen' : 'Entfernen und löschen'}
        </Button>
      </div>
    </form>
  )
}
