// „Woche kopieren …“ (#670, spec Phase 10 P9): one plan's entries of the shown week, appended to another week or to
// another plan's (#852, `foodly.mealPlan.copy`). A Dialog on the desktop, a bottom sheet on the phone, like
// „Einplanen“. Callers key it per opening, so every open starts from the filter's plan and next week.
import { useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import {
  Alert,
  AlertDescription,
  Button,
  Calendar,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  SheetClose,
  Spinner,
} from '@postxl/ui-components'
import { foodly } from '../../api'
import type { Group, MealPlanCopyResult, MealPlanEntry, MealSlot } from '../../api/protocol'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { useSlideOut } from '../../hooks/useSlideOut'
import { errorMessage } from '../../lib/errorMessage'
import { addDays, formatDayLabel, localISODate, startOfWeek } from '../../planner/dates'
import { slotInPlan } from '../../planner/slots'
import { filterEntries, type PlanTarget } from '../../planner/urlState'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { Segment } from '../list/Segment'
import { calendarText } from './calendarText'
import { Field } from './PlanEntryDialog'
import { PlanFilter } from './PlanFilter'

const TITLE = 'Woche kopieren'
const DESCRIPTION = 'Die Einträge eines Plans aus dieser Woche in eine andere Woche oder einen anderen Plan kopieren'
export const ADDED_HINT = 'Einträge werden zusätzlich angelegt, vorhandene bleiben.'
export const EMPTY_HINT = 'In dieser Woche ist nichts geplant.'
export const SAME_WEEK_HINT = 'Im selben Plan geht das nur in eine andere Woche.'

type Target = 'next' | 'other'

export function CopyWeekDialog({
  open,
  onClose,
  onCopied,
  weekStart,
  entries,
  slots,
  groups,
  plan: initialPlan,
  returnFocusTo,
}: {
  open: boolean
  onClose: () => void
  /** `plan` is the plan copied into (it may differ from the page's filter). */
  onCopied: (result: MealPlanCopyResult, targetFrom: Date, plan: PlanTarget) => void
  /** Monday of the shown week. */
  weekStart: Date
  /** The shown week's entries of every plan; the dialog picks the chosen plan's. */
  entries: MealPlanEntry[]
  /** The slots of every plan. */
  slots: MealSlot[]
  groups: Group[]
  plan: PlanTarget
  /** It opens from a menu entry that is gone on close; focus goes back here (the menu's ⋯). */
  returnFocusTo: RefObject<HTMLElement | null>
}) {
  const isDesktop = useIsDesktop()
  const offline = useOffline()
  const offlineHintId = useId()
  const emptyHintId = useId()
  const sameWeekHintId = useId()
  const [plan, setPlan] = useState<PlanTarget>(initialPlan)
  // null: the copied plan itself, also after that one changes.
  const [otherPlan, setOtherPlan] = useState<PlanTarget | null>(null)
  const [target, setTarget] = useState<Target>('next')
  // Any day of the other week; the copy starts on its Monday.
  const [otherDay, setOtherDay] = useState(() => addDays(weekStart, 14))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)

  const weekEnd = addDays(weekStart, 6)
  const targetFrom = target === 'next' ? addDays(weekStart, 7) : startOfWeek(otherDay)
  const source = filterEntries(entries, plan)
  const empty = source.length === 0
  const targetPlan = otherPlan ?? plan
  const samePlan = targetPlan === plan
  const sameWeek = samePlan && localISODate(targetFrom) === localISODate(weekStart)
  const loose = samePlan ? 0 : source.filter((e) => e.slotId !== null && !slotInPlan(e, slots, targetPlan)).length
  const canCopy = !empty && !sameWeek

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!canCopy || offline || inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const result = await foodly.mealPlan.copy({
        ...(plan === 'me' ? {} : { groupId: plan }),
        from: localISODate(weekStart),
        to: localISODate(weekEnd),
        targetFrom: localISODate(targetFrom),
        ...(samePlan ? {} : { target: { groupId: targetPlan === 'me' ? null : targetPlan } }),
      })
      onCopied(result, targetFrom, targetPlan)
    } catch (err) {
      setError(errorMessage(err, 'Kopieren fehlgeschlagen'))
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  const onCloseAutoFocus = (e: Event) => {
    e.preventDefault()
    returnFocusTo.current?.focus()
  }

  const { leaving, leave } = useSlideOut()
  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the copy running behind a closed dialog.
    if (!next && !pending) leave(onClose)
  }

  const fields = (
    <div className="flex flex-col gap-4">
      <Field label="Plan">
        <PlanFilter
          value={plan}
          groups={groups}
          onChange={(p) => {
            setPlan(p)
            setError(null)
          }}
        />
      </Field>
      {groups.length > 0 && (
        <Field label="Zielplan">
          <PlanFilter
            label="Zielplan"
            value={targetPlan}
            groups={groups}
            onChange={(p) => {
              setOtherPlan(p === plan ? null : p)
              setError(null)
            }}
          />
        </Field>
      )}
      <Field label="Zielwoche">
        <Segment
          aria-label="Zielwoche"
          value={target}
          onChange={(t) => {
            setTarget(t)
            setError(null)
          }}
          withLabels
          full
          itemClassName="h-8 touch:h-10"
          options={[
            { value: 'next', label: 'Nächste Woche' },
            { value: 'other', label: 'Andere Woche' },
          ]}
        />
        <p className="text-sm tabular-nums">
          {formatDayLabel(targetFrom)} – {formatDayLabel(addDays(targetFrom, 6))}
        </p>
        {target === 'other' && (
          <Calendar
            mode="single"
            required
            selected={otherDay}
            defaultMonth={otherDay}
            weekStartsOn={1}
            // The shown week itself is a target only in another plan.
            disabled={samePlan ? { from: weekStart, to: weekEnd } : undefined}
            onSelect={(d: Date | undefined) => {
              if (!d) return
              setOtherDay(d)
              setError(null)
            }}
            {...calendarText}
          />
        )}
      </Field>
      <p className="text-sm text-muted-foreground">{ADDED_HINT}</p>
      <p role="status" className="text-sm empty:hidden">
        {loose === 1 && '1 Eintrag ohne passenden Slot wird eine Überlegung.'}
        {loose > 1 && `${loose} Einträge ohne passenden Slot werden Überlegungen.`}
      </p>
      {sameWeek && (
        <p id={sameWeekHintId} className="text-sm text-muted-foreground">
          {SAME_WEEK_HINT}
        </p>
      )}
      {empty && (
        <p id={emptyHintId} className="text-sm text-muted-foreground">
          {EMPTY_HINT}
        </p>
      )}
      {offline && (
        <p id={offlineHintId} className="text-sm text-muted-foreground">
          Kopieren ist offline nicht möglich.
        </p>
      )}
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  )

  // aria-disabled, not disabled: the button stays focusable, so its reason (empty week, offline, same week) is read out.
  const copy = (
    <Button
      type="submit"
      aria-disabled={!canCopy || pending || offline || undefined}
      aria-describedby={empty ? emptyHintId : offline ? offlineHintId : sameWeek ? sameWeekHintId : undefined}
      className="gap-1.5 touch:h-10 aria-disabled:pointer-events-none aria-disabled:opacity-50"
    >
      {pending && <Spinner className="size-4" />}
      Kopieren
    </Button>
  )
  const cancel = (Close: typeof DialogClose | typeof SheetClose) => (
    <Button asChild variant="outline" className="touch:h-10">
      <Close disabled={pending}>Abbrechen</Close>
    </Button>
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent showCloseButton={false} onCloseAutoFocus={onCloseAutoFocus} className="sm:max-w-md">
          <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{TITLE}</DialogTitle>
              <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
            </DialogHeader>
            {fields}
            <DialogFooter>
              {cancel(DialogClose)}
              {copy}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    )
  }
  return (
    <BottomSheetRoot open={open && !leaving} onOpenChange={onOpenChange}>
      <BottomSheet title={TITLE} description={DESCRIPTION} onCloseAutoFocus={onCloseAutoFocus}>
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          {fields}
          <div className="flex justify-end gap-2">
            {cancel(SheetClose)}
            {copy}
          </div>
        </form>
      </BottomSheet>
    </BottomSheetRoot>
  )
}
