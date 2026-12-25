// „Woche kopieren …“ (#670, spec Phase 10 P9): one plan's entries of the shown week, appended to another week or to
// another plan's (#852, `foodly.mealPlan.copy`). A Dialog on the desktop, a bottom sheet on the phone, like
// „Einplanen“. Callers key it per opening, so every open starts from the filter's plan and next week. Into a plan with
// other slots a second step comes first: CopyAssignment (#853), loaded when needed.
import { lazy, Suspense, useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react'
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
import { ApiError } from '../../api/http'
import type { Group, MealPlanCopyResult, MealPlanEntry, MealSlot } from '../../api/protocol'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { useSlideOut } from '../../hooks/useSlideOut'
import { errorMessage } from '../../lib/errorMessage'
import { addDays, daysBetween, formatDayLabel, localISODate, startOfWeek } from '../../planner/dates'
import { defaultPlaces, sameSlotNames, slotInPlan, type Places } from '../../planner/slots'
import { filterEntries, type PlanTarget } from '../../planner/urlState'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { Segment } from '../list/Segment'
import { calendarText } from './calendarText'
import { Field } from './PlanEntryDialog'
import { PlanFilter } from './PlanFilter'

const CopyAssignment = lazy(() => import('./CopyAssignment').then((m) => ({ default: m.CopyAssignment })))

const TITLE = 'Woche kopieren'
const ASSIGN_TITLE = 'Einträge zuordnen'
const DESCRIPTION = 'Die Einträge eines Plans aus dieser Woche in eine andere Woche oder einen anderen Plan kopieren'
const OUTDATED = 'Die Woche oder die Slots wurden inzwischen geändert. Bitte abbrechen und neu beginnen.'
const ASSIGN_DESCRIPTION = 'Festlegen, an welchem Tag und in welchem Slot des Zielplans jeder Eintrag landet'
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

  // The second step; `for` is what the places were made for, so „Zurück“ and „Weiter“ alone don't undo them.
  const needsPlaces = !samePlan && !sameSlotNames(slots, plan, targetPlan)
  const [step, setStep] = useState<'week' | 'assign'>('week')
  const [assigned, setAssigned] = useState<{ for: string; places: Places }>({ for: '', places: new Map() })
  const assigning = step === 'assign'
  const [placesReady, setPlacesReady] = useState(false)
  const next = () => {
    const key = [plan, targetPlan, localISODate(targetFrom)].join('/')
    if (assigned.for !== key)
      setAssigned({ for: key, places: defaultPlaces(source, slots, targetPlan, daysBetween(weekStart, targetFrom)) })
    setError(null)
    setPlacesReady(false)
    setStep('assign')
  }
  const back = () => {
    setError(null)
    setStep('week')
  }
  // The pressed button goes with its step. Focus lands on the new step's head and not on „Kopieren“, which a second
  // Enter would press; back again, on „Weiter“.
  const assignRef = useRef<HTMLDivElement>(null)
  const nextRef = useRef<HTMLDivElement>(null)
  const shownStep = useRef(step)
  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    if (step === 'assign') assignRef.current?.focus()
    else nextRef.current?.querySelector<HTMLElement>('button[type=submit]')?.focus()
  }, [step])
  const canCopy = !empty && !sameWeek && (!assigning || placesReady)

  const escapeRef = useRef<(() => boolean) | null>(null)
  const onEscapeKeyDown = (e: KeyboardEvent) => {
    if (escapeRef.current?.()) e.preventDefault()
  }

  const submit = async () => {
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
        ...(assigning
          ? {
              assignments: source.flatMap((e) => {
                const place = assigned.places.get(e.id)
                return place ? [{ entryId: e.id, ...place }] : []
              }),
            }
          : {}),
      })
      onCopied(result, targetFrom, targetPlan)
    } catch (err) {
      // 422: someone else has deleted an entry of the week or a slot meanwhile, so trying again fails, too.
      const outdated = assigning && err instanceof ApiError && err.status === 422
      setError(outdated ? OUTDATED : errorMessage(err, 'Kopieren fehlgeschlagen'))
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

  const notes = (
    <>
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
    </>
  )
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
      {notes}
    </div>
  )

  // aria-disabled, not disabled: the button stays focusable, so its reason (empty week, offline, same week) is read out.
  const copy = (
    <Button
      // Keyed per step, or the press on „Weiter“ would go on to its successor.
      key={step}
      type={assigning ? 'button' : 'submit'}
      onClick={assigning ? () => void submit() : undefined}
      aria-disabled={!canCopy || pending || offline || undefined}
      aria-describedby={empty ? emptyHintId : offline ? offlineHintId : sameWeek ? sameWeekHintId : undefined}
      className="gap-1.5 touch:h-10 aria-disabled:pointer-events-none aria-disabled:opacity-50"
    >
      {pending && <Spinner className="size-4" />}
      {needsPlaces && !assigning ? 'Weiter' : 'Kopieren'}
    </Button>
  )
  const cancel = (Close: typeof DialogClose | typeof SheetClose) => (
    <Button asChild variant="outline" className="touch:h-10">
      <Close disabled={pending}>Abbrechen</Close>
    </Button>
  )

  const backButton = (
    <Button variant="outline" className="touch:h-10" disabled={pending} onClick={back}>
      Zurück
    </Button>
  )
  const assignment = (
    <div ref={assignRef} tabIndex={-1} className="flex flex-col gap-3 outline-none">
      <Suspense fallback={<Spinner className="mx-auto my-8 size-5" />}>
        <CopyAssignment
          entries={source}
          slots={slots}
          plan={plan}
          targetPlan={targetPlan}
          planName={(p) => (p === 'me' ? 'Ich' : (groups.find((g) => g.id === p)?.name ?? 'Gruppe'))}
          weekStart={weekStart}
          targetFrom={targetFrom}
          places={assigned.places}
          onPlace={(id, place) => setAssigned((a) => ({ ...a, places: new Map(a.places).set(id, place) }))}
          disabled={pending}
          escapeRef={escapeRef}
          onReady={() => setPlacesReady(true)}
        />
      </Suspense>
    </div>
  )
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!needsPlaces) void submit()
    else if (canCopy && !offline) next()
  }

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={onEscapeKeyDown}
          className={assigning ? 'flex max-h-[85dvh] flex-col gap-4 sm:max-w-4xl' : 'sm:max-w-md'}
        >
          {assigning ? (
            <>
              <DialogHeader>
                <DialogTitle>{ASSIGN_TITLE}</DialogTitle>
                <DialogDescription className="sr-only">{ASSIGN_DESCRIPTION}</DialogDescription>
              </DialogHeader>
              {/* Room for the focus rings, which the scroll box would cut off. */}
              <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">{assignment}</div>
              {notes}
              <DialogFooter>
                <div className="mr-auto">{backButton}</div>
                {cancel(DialogClose)}
                {copy}
              </DialogFooter>
            </>
          ) : (
            <form onSubmit={onSubmit} className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>{TITLE}</DialogTitle>
                <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
              </DialogHeader>
              {fields}
              <div ref={nextRef}>
                <DialogFooter>
                  {cancel(DialogClose)}
                  {copy}
                </DialogFooter>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    )
  }
  return (
    // While assigning only the grip drags the sheet: a finger on the entries scrolls or drags those.
    <BottomSheetRoot open={open && !leaving} onOpenChange={onOpenChange} handleOnly={assigning}>
      <BottomSheet
        title={assigning ? ASSIGN_TITLE : TITLE}
        description={assigning ? ASSIGN_DESCRIPTION : DESCRIPTION}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={onEscapeKeyDown}
        footer={
          assigning && (
            <div className="flex flex-col gap-3 border-t border-divider px-4 py-3">
              {notes}
              <div className="flex justify-between gap-2">
                {backButton}
                {copy}
              </div>
            </div>
          )
        }
      >
        {assigning ? (
          assignment
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            {fields}
            <div ref={nextRef} className="flex justify-end gap-2">
              {cancel(SheetClose)}
              {copy}
            </div>
          </form>
        )}
      </BottomSheet>
    </BottomSheetRoot>
  )
}
