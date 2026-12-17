// „Einplanen“ (#667, spec Phase 10): a recipe or a free text for one day, meal and plan, in a Dialog on the desktop and
// a bottom sheet on the phone (the CategoryEditDialog pattern). Callers key it per opening and pass the preset
// (day, meal, plan; P7 also the recipe), so every open starts fresh. With an `entry` it is „Eintrag bearbeiten“ (#668):
// plan and recipe are read-only, servings, text, day and meal change (a move lands at the end), and it deletes.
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
import { Link } from 'react-router'
import { ApiError, foodly } from '../../api'
import { MEALS } from '../../api/mealPlan'
import type {
  Group,
  GroupId,
  Meal,
  MealPlanEntry,
  MealPlanEntryInput,
  MealPlanEntryPatch,
  Recipe,
} from '../../api/protocol'
import { hasPortions } from '../../api/views'
import { stepServings } from '../../cook/size'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { errorMessage } from '../../lib/errorMessage'
import { formatDayLabel, formatRangeTitle, localISODate, parseISODate, WEEKDAYS_FROM_MONDAY } from '../../planner/dates'
import { MEAL_LABELS } from '../../planner/grouping'
import { BottomSheet } from '../BottomSheet'
import { TagText } from '../TagText'
import { Segment } from '../list/Segment'
import { TriggerButton } from '../TriggerButton'
import { DeleteEntryButton } from './DeleteEntryButton'
import { PlanFilter } from './PlanFilter'
import { RecipePicker } from './RecipePicker'

const TITLE = 'Einplanen'
const DESCRIPTION = 'Rezept oder Freitext für einen Tag und eine Mahlzeit einplanen'
const EDIT_TITLE = 'Eintrag bearbeiten'
const EDIT_DESCRIPTION = 'Portionen, Text, Tag oder Mahlzeit ändern oder den Eintrag löschen'
export const ENTRY_GONE = 'Eintrag wurde inzwischen entfernt'
export const TEXT_MAX = 120
export const NOT_VISIBLE_TO_GROUP = 'Nicht alle in der Gruppe sehen dieses Rezept. Teile es zuerst mit der Gruppe.'

export type PlanTarget = 'me' | GroupId
export type PlanEntryPreset = { date: Date; meal: Meal; plan: PlanTarget; recipe?: Recipe }

type Kind = 'recipe' | 'text'

// The dialog opens either to plan (a preset) or to edit one entry.
export type PlanEntryTarget =
  | { preset: PlanEntryPreset; entry?: undefined }
  | { entry: MealPlanEntry; preset?: undefined }

function usePlanEntryDraft(target: PlanEntryTarget, onSaved: (entry: MealPlanEntry) => void, onGone: () => void) {
  const { entry } = target
  const start = entry
    ? { date: parseISODate(entry.date) ?? new Date(), meal: entry.meal, plan: entry.groupId ?? ('me' as const) }
    : target.preset
  const [kind, setKind] = useState<Kind>(entry && entry.recipe === null ? 'text' : 'recipe')
  const [recipe, setRecipeState] = useState<Recipe | null>(target.preset?.recipe ?? null)
  const [servings, setServings] = useState<number | null>(
    entry ? entry.servings : portionsOf(target.preset.recipe ?? null),
  )
  const [text, setText] = useState(entry?.text ?? '')
  const [date, setDate] = useState(start.date)
  const [meal, setMeal] = useState(start.meal)
  const [plan, setPlan] = useState<PlanTarget>(start.plan)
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
  // plannable there: the choice starts over instead of failing with the 422 on save. A preset recipe (from the recipe
  // itself, P7) is the point of the dialog and stays; the 422 explains a group that can't see it.
  const fixedRecipe = target.preset?.recipe !== undefined
  const choosePlan = (next: PlanTarget) => {
    if (next !== plan && next !== 'me' && !fixedRecipe) setRecipe(null)
    setPlan(next)
    setError(null)
  }

  const textValid = trimmed.length > 0 && trimmed.length <= TEXT_MAX
  // An edit sends only what changed; with nothing changed there is nothing to save.
  const patch: MealPlanEntryPatch = {}
  if (entry) {
    const iso = localISODate(date)
    if (iso !== entry.date) patch.date = iso
    if (meal !== entry.meal) patch.meal = meal
    if (entry.recipe === null && trimmed !== entry.text) patch.text = trimmed
    if (entry.recipe !== null && servings !== entry.servings) patch.servings = servings
  }
  const canSave = entry
    ? Object.keys(patch).length > 0 && (entry.recipe !== null || textValid)
    : kind === 'recipe'
      ? recipe !== null
      : textValid

  const save = (): Promise<MealPlanEntry> => {
    if (entry) return foodly.mealPlan.update(entry.id, patch)
    const where = { date: localISODate(date), meal, ...(plan === 'me' ? {} : { groupId: plan }) }
    // Without a portion count the recipe has no servings to scale, so the entry stores none (null).
    const input: MealPlanEntryInput =
      kind === 'recipe' && recipe
        ? { ...where, recipeId: recipe.id, servings: hasPortions(recipe.sizeNumber) ? servings : null }
        : { ...where, text: trimmed }
    return foodly.mealPlan.create(input)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!canSave || inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      onSaved(await save())
    } catch (err) {
      if (entry && err instanceof ApiError && err.status === 404) onGone()
      else
        setError(
          err instanceof ApiError && err.code === 'RECIPE_NOT_VISIBLE_TO_GROUP'
            ? NOT_VISIBLE_TO_GROUP
            : errorMessage(err, entry ? 'Speichern fehlgeschlagen' : 'Einplanen fehlgeschlagen'),
        )
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return {
    entry,
    fixedRecipe,
    kind,
    setKind: changed(setKind),
    recipe,
    setRecipe,
    servings,
    setServings: changed(setServings),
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
  onDeleted,
  onGone,
  groups,
  onCloseAutoFocus,
  ...target
}: {
  open: boolean
  onClose: () => void
  onSaved: (entry: MealPlanEntry) => void
  /** Edit only: the entry was deleted. */
  onDeleted?: () => void
  /** Edit only: the server no longer knows the entry (404 on save or delete). */
  onGone?: () => void
  groups: Group[]
  /** Where focus goes on close, when the opener is gone (a menu item). */
  onCloseAutoFocus?: (e: Event) => void
} & PlanEntryTarget) {
  const isDesktop = useIsDesktop()
  const coarse = useCoarsePointer()
  const firstFieldRef = useRef<HTMLInputElement>(null)
  const gone = onGone ?? onClose
  const draft = usePlanEntryDraft(target, onSaved, gone)
  const title = target.entry ? EDIT_TITLE : TITLE
  const description = target.entry ? EDIT_DESCRIPTION : DESCRIPTION

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !draft.pending) onClose()
  }

  // A mouse goes straight into the search (editing a free text: into the text); touch focuses the container so the
  // keyboard stays shut (#639).
  const onOpenAutoFocus = (e: Event) => {
    e.preventDefault()
    if (!coarse && firstFieldRef.current) firstFieldRef.current.focus()
    else (e.target as HTMLElement | null)?.focus()
  }

  // Radix returns focus only to a DialogTrigger, and this dialog has none (it opens from many places): it goes back to
  // what had focus when it opened, unless the caller sends it elsewhere.
  const [opener] = useState(() => document.activeElement)
  const returnFocus = (e: Event) => {
    onCloseAutoFocus?.(e)
    if (e.defaultPrevented) return
    e.preventDefault()
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
  }

  const fields = (
    <PlanEntryFields draft={draft} groups={groups} firstFieldRef={firstFieldRef} inlineCalendar={!isDesktop} />
  )

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const cancel = (Close: typeof DialogClose | typeof SheetClose): ReactNode => (
    <Button asChild variant="outline" className="touch:h-10">
      <Close disabled={draft.pending}>Abbrechen</Close>
    </Button>
  )
  const save = <PlanSaveButton draft={draft} />
  // Delete sits apart from „Abbrechen“/„Speichern“, at the start of the row.
  const remove = target.entry && (
    <DeleteEntryButton
      entry={target.entry}
      disabled={draft.pending}
      onDeleted={onDeleted ?? onClose}
      onGone={gone}
      className="mr-auto"
    />
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={returnFocus}
          className="sm:max-w-lg"
        >
          <form onSubmit={(e) => void draft.submit(e)} className="flex min-h-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription className="sr-only">{description}</DialogDescription>
            </DialogHeader>
            {fields}
            <DialogFooter>
              {remove}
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
      <BottomSheet
        title={title}
        description={description}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={returnFocus}
      >
        <form onSubmit={(e) => void draft.submit(e)} className="flex flex-col gap-4">
          {fields}
          <div className="flex justify-end gap-2">
            {remove}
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
  firstFieldRef,
  inlineCalendar,
}: {
  draft: Draft
  groups: Group[]
  firstFieldRef: RefObject<HTMLInputElement>
  inlineCalendar: boolean
}) {
  const textId = useId()
  const group = draft.plan === 'me' ? undefined : draft.plan
  const { entry } = draft
  const textField = (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={textId} className="text-xs font-normal text-muted-foreground">
        Freitext
      </Label>
      <Input
        id={textId}
        ref={entry ? firstFieldRef : undefined}
        value={draft.text}
        onChange={(e) => draft.setText(e.target.value)}
        maxLength={TEXT_MAX}
        autoComplete="off"
        placeholder="z. B. Essen gehen"
        className="touch:h-10"
      />
    </div>
  )
  // Edit: an entry's recipe stays (spec: Rezept tauschen is a non-goal), its servings may change.
  const servingsBase = entry ? entry.servings : (draft.recipe?.sizeNumber ?? null)
  const showServings = entry ? entry.recipe !== null : draft.recipe !== null

  return (
    <div className="flex min-h-0 flex-col gap-4">
      {entry ? (
        entry.recipe === null ? (
          textField
        ) : (
          <Field label="Rezept">
            <EntryRecipe recipe={entry.recipe} />
          </Field>
        )
      ) : draft.fixedRecipe && draft.recipe ? (
        <Field label="Rezept">
          <EntryRecipe recipe={draft.recipe} link={false} />
        </Field>
      ) : (
        <>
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
            <RecipePicker group={group} value={draft.recipe} onChange={draft.setRecipe} searchRef={firstFieldRef} />
          ) : (
            textField
          )}
        </>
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
        {entry ? (
          <span className="text-sm">
            {entry.groupId === null ? 'Ich' : (groups.find((g) => g.id === entry.groupId)?.name ?? 'Gruppe')}
          </span>
        ) : (
          <PlanFilter
            value={draft.plan}
            groups={groups}
            withAll={false}
            onChange={(p) => draft.setPlan(p === 'all' ? 'me' : p)}
          />
        )}
      </Field>

      {draft.kind === 'recipe' && showServings && draft.servings !== null && (
        <Field label="Portionen">
          <ServingsStepper value={draft.servings} base={servingsBase ?? 1} onChange={(n) => draft.setServings(n)} />
        </Field>
      )}

      {draft.offline && (
        <p id={draft.offlineHintId} className="text-sm text-muted-foreground">
          {entry ? 'Ändern' : 'Einplanen'} ist offline nicht möglich.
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

// A recipe the user can no longer see has no name and no link („Kein Zugriff“, spec B-P).
function EntryRecipe({ recipe, link = true }: { recipe: { id: number; name: string | null }; link?: boolean }) {
  if (recipe.name === null) return <span className="text-sm text-muted-foreground">Kein Zugriff</span>
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <span className="min-w-0 text-sm font-medium">
        <TagText value={recipe.name} />
      </span>
      {link && (
        <Button asChild variant="link" size="sm" className="h-auto px-0 touch:min-h-10">
          <Link to={`/recipes/${recipe.id}`}>Rezept öffnen</Link>
        </Button>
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
      {draft.entry ? 'Speichern' : 'Einplanen'}
    </Button>
  )
}
