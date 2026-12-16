// „Einplanen“ (#667, spec Phase 10): a recipe or a free text for one day, meal and plan, in a Dialog on the desktop and
// a bottom sheet on the phone (the CategoryEditDialog pattern). Callers key it per opening and pass the preset
// (day, meal, plan; P7 also the recipe), so every open starts fresh.
import { useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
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
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sheet,
  SheetClose,
  Spinner,
} from '@postxl/ui-components'
import { CalendarDays, Minus, Plus } from 'lucide-react'
import { ApiError, foodly } from '../../api'
import { MEALS } from '../../api/mealPlan'
import type { Group, GroupId, Meal, MealPlanEntry, MealPlanEntryInput, Recipe } from '../../api/protocol'
import { hasPortions } from '../../api/views'
import { stepServings } from '../../cook/size'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { errorMessage } from '../../lib/errorMessage'
import { formatDayLabel, formatRangeTitle, localISODate, WEEKDAYS_FROM_MONDAY } from '../../planner/dates'
import { MEAL_LABELS } from '../../planner/grouping'
import { BottomSheet } from '../BottomSheet'
import { Segment } from '../list/Segment'
import { TriggerButton } from '../TriggerButton'
import { PlanFilter } from './PlanFilter'
import { RecipePicker } from './RecipePicker'

const TITLE = 'Einplanen'
const DESCRIPTION = 'Rezept oder Freitext für einen Tag und eine Mahlzeit einplanen'
export const TEXT_MAX = 120
export const NOT_VISIBLE_TO_GROUP = 'Nicht alle in der Gruppe sehen dieses Rezept. Teile es zuerst mit der Gruppe.'

export type PlanTarget = 'me' | GroupId
export type PlanEntryPreset = { date: Date; meal: Meal; plan: PlanTarget; recipe?: Recipe }

type Kind = 'recipe' | 'text'

function usePlanEntryDraft(preset: PlanEntryPreset, onSaved: (entry: MealPlanEntry) => void) {
  const [kind, setKind] = useState<Kind>('recipe')
  const [recipe, setRecipeState] = useState<Recipe | null>(preset.recipe ?? null)
  const [servings, setServings] = useState<number | null>(portionsOf(preset.recipe ?? null))
  const [text, setText] = useState('')
  const [date, setDate] = useState(preset.date)
  const [meal, setMeal] = useState(preset.meal)
  const [plan, setPlan] = useState<PlanTarget>(preset.plan)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)
  const offline = useOffline()
  const offlineHintId = useId()
  const trimmed = text.trim()

  // Any change answers the last error (the 422 belongs to the plan and recipe it was sent with).
  const changed =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setError(null)
    }
  const setRecipe = (next: Recipe | null) => {
    setRecipeState(next)
    setServings(portionsOf(next))
    setError(null)
  }
  // A group's list only holds the recipes every member sees (filters.group), so a recipe chosen for oneself may not be
  // plannable there: the choice starts over instead of failing with the 422 on save.
  const choosePlan = (next: PlanTarget) => {
    if (next !== plan && next !== 'me') setRecipe(null)
    setPlan(next)
    setError(null)
  }

  const canSave = kind === 'recipe' ? recipe !== null : trimmed.length > 0 && trimmed.length <= TEXT_MAX

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!canSave || inFlight.current || offline) return
    const target = { date: localISODate(date), meal, ...(plan === 'me' ? {} : { groupId: plan }) }
    // Without a portion count the recipe has no servings to scale, so the entry stores none (null).
    const input: MealPlanEntryInput =
      kind === 'recipe' && recipe
        ? { ...target, recipeId: recipe.id, servings: hasPortions(recipe.sizeNumber) ? servings : null }
        : { ...target, text: trimmed }
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const entry = await foodly.mealPlan.create(input)
      onSaved(entry)
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'RECIPE_NOT_VISIBLE_TO_GROUP'
          ? NOT_VISIBLE_TO_GROUP
          : errorMessage(err, 'Einplanen fehlgeschlagen'),
      )
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return {
    kind,
    setKind: changed(setKind),
    recipe,
    setRecipe,
    servings,
    setServings,
    text,
    setText: changed(setText),
    date,
    setDate: changed(setDate),
    meal,
    setMeal: changed(setMeal),
    plan,
    setPlan: choosePlan,
    pending,
    error,
    offline,
    offlineHintId,
    canSave,
    submit,
  }
}

function portionsOf(recipe: Recipe | null): number | null {
  return recipe && hasPortions(recipe.sizeNumber) ? recipe.sizeNumber : null
}

type Draft = ReturnType<typeof usePlanEntryDraft>

export function PlanEntryDialog({
  open,
  onClose,
  onSaved,
  groups,
  preset,
}: {
  open: boolean
  onClose: () => void
  onSaved: (entry: MealPlanEntry) => void
  groups: Group[]
  preset: PlanEntryPreset
}) {
  const isDesktop = useIsDesktop()
  const coarse = useCoarsePointer()
  const searchRef = useRef<HTMLInputElement>(null)
  const draft = usePlanEntryDraft(preset, onSaved)

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !draft.pending) onClose()
  }

  // A mouse goes straight into the search; touch focuses the container so the keyboard stays shut (#639).
  const onOpenAutoFocus = (e: Event) => {
    e.preventDefault()
    if (!coarse && searchRef.current) searchRef.current.focus()
    else (e.target as HTMLElement | null)?.focus()
  }

  const fields = <PlanEntryFields draft={draft} groups={groups} searchRef={searchRef} inlineCalendar={!isDesktop} />

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const cancel = (Close: typeof DialogClose | typeof SheetClose): ReactNode => (
    <Button asChild variant="outline" className="touch:h-10">
      <Close disabled={draft.pending}>Abbrechen</Close>
    </Button>
  )
  const save = <PlanSaveButton draft={draft} />

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent showCloseButton={false} onOpenAutoFocus={onOpenAutoFocus} className="sm:max-w-lg">
          <form onSubmit={(e) => void draft.submit(e)} className="flex min-h-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{TITLE}</DialogTitle>
              <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
            </DialogHeader>
            {fields}
            <DialogFooter>
              {cancel(DialogClose)}
              {save}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <BottomSheet title={TITLE} description={DESCRIPTION} onOpenAutoFocus={onOpenAutoFocus}>
        <form onSubmit={(e) => void draft.submit(e)} className="flex flex-col gap-4">
          {fields}
          <div className="flex justify-end gap-2">
            {cancel(SheetClose)}
            {save}
          </div>
        </form>
      </BottomSheet>
    </Sheet>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-1.5">
      <span id={id} className="text-xs text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  )
}

function PlanEntryFields({
  draft,
  groups,
  searchRef,
  inlineCalendar,
}: {
  draft: Draft
  groups: Group[]
  searchRef: RefObject<HTMLInputElement>
  inlineCalendar: boolean
}) {
  const textId = useId()
  const group = draft.plan === 'me' ? undefined : draft.plan

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <Segment
        aria-label="Art"
        value={draft.kind}
        onChange={draft.setKind}
        withLabels
        full
        itemClassName="h-8 touch:h-10"
        options={[
          { value: 'recipe', label: 'Rezept' },
          { value: 'text', label: 'Freitext' },
        ]}
      />

      {draft.kind === 'recipe' ? (
        <RecipePicker group={group} value={draft.recipe} onChange={draft.setRecipe} searchRef={searchRef} />
      ) : (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={textId} className="text-xs font-normal text-muted-foreground">
            Freitext
          </Label>
          <Input
            id={textId}
            value={draft.text}
            onChange={(e) => draft.setText(e.target.value)}
            maxLength={TEXT_MAX}
            autoComplete="off"
            placeholder="z. B. Essen gehen"
            className="touch:h-10"
          />
        </div>
      )}

      <Field label="Tag">
        <DayField date={draft.date} onChange={draft.setDate} inline={inlineCalendar} />
      </Field>

      <Field label="Mahlzeit">
        <Segment
          aria-label="Mahlzeit"
          value={draft.meal}
          onChange={draft.setMeal}
          withLabels
          full
          itemClassName="h-8 touch:h-10"
          options={MEALS.map((m) => ({ value: m, label: MEAL_LABELS[m] }))}
        />
      </Field>

      <Field label="Plan">
        <PlanFilter
          value={draft.plan}
          groups={groups}
          withAll={false}
          onChange={(p) => draft.setPlan(p === 'all' ? 'me' : p)}
        />
      </Field>

      {draft.kind === 'recipe' && draft.recipe && draft.servings !== null && (
        <Field label="Portionen">
          <ServingsStepper
            value={draft.servings}
            base={draft.recipe.sizeNumber ?? 1}
            onChange={(n) => draft.setServings(n)}
          />
        </Field>
      )}

      {draft.offline && (
        <p id={draft.offlineHintId} className="text-sm text-muted-foreground">
          Einplanen ist offline nicht möglich.
        </p>
      )}
      {draft.error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{draft.error}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

// German captions and labels without a date-fns locale (it is not a dependency of the app).
const calendarText = {
  formatters: {
    formatCaption: (month: Date) => formatRangeTitle('month', month),
    formatWeekdayName: (day: Date) => WEEKDAYS_FROM_MONDAY[(day.getDay() + 6) % 7],
  },
  labels: {
    labelDayButton: (day: Date, modifiers: { today?: boolean; selected?: boolean }) =>
      `${formatDayLabel(day)}${modifiers.today ? ', heute' : ''}${modifiers.selected ? ', ausgewählt' : ''}`,
    labelNext: () => 'Nächster Monat',
    labelPrevious: () => 'Voriger Monat',
    labelGrid: (month: Date) => formatRangeTitle('month', month),
  },
}

function DayField({ date, onChange, inline }: { date: Date; onChange: (d: Date) => void; inline: boolean }) {
  const [open, setOpen] = useState(false)
  const calendar = (
    <Calendar
      mode="single"
      required
      selected={date}
      defaultMonth={date}
      weekStartsOn={1}
      onSelect={(d: Date | undefined) => {
        if (!d) return
        onChange(d)
        setOpen(false)
      }}
      {...calendarText}
    />
  )
  if (inline) {
    return (
      <div className="flex flex-col items-start gap-1">
        <span className="text-sm font-medium tabular-nums">{formatDayLabel(date)}</span>
        {calendar}
      </div>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <TriggerButton
          variant="outline"
          className="justify-start gap-2 self-start tabular-nums"
          aria-label={`Tag: ${formatDayLabel(date)}`}
        >
          <CalendarDays aria-hidden className="size-4" />
          {formatDayLabel(date)}
        </TriggerButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        {calendar}
      </PopoverContent>
    </Popover>
  )
}

function ServingsStepper({ value, base, onChange }: { value: number; base: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="iconSm"
        className="touch:size-10"
        aria-label="Weniger Portionen"
        disabled={value <= Math.min(1, base)}
        onClick={() => onChange(stepServings(value, -1, base))}
      >
        <Minus aria-hidden className="size-4" />
      </Button>
      <output aria-live="polite" className="min-w-8 text-center text-sm tabular-nums">
        {value.toLocaleString('de-DE')}
      </output>
      <Button
        type="button"
        variant="outline"
        size="iconSm"
        className="touch:size-10"
        aria-label="Mehr Portionen"
        onClick={() => onChange(stepServings(value, 1, base))}
      >
        <Plus aria-hidden className="size-4" />
      </Button>
    </div>
  )
}

// aria-disabled instead of disabled while saving or offline keeps focus on the button (see CategorySaveButton): both
// can change under it. A missing recipe or text can't, so that one is a plain disabled.
function PlanSaveButton({ draft }: { draft: Draft }) {
  return (
    <Button
      type="submit"
      disabled={!draft.canSave}
      aria-disabled={draft.pending || draft.offline || undefined}
      aria-describedby={draft.offline ? draft.offlineHintId : undefined}
      className="gap-1.5 touch:h-10 aria-disabled:pointer-events-none aria-disabled:opacity-50"
    >
      {draft.pending && <Spinner className="size-4" />}
      Einplanen
    </Button>
  )
}
