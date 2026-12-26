// „Einplanen“ (#667, spec Phase 10): a recipe or a free text for one day, slot (#845) and plan, in a Dialog on the desktop and
// a bottom sheet on the phone (the CategoryEditDialog pattern). Callers key it per opening and pass the preset
// (day, slot, plan; P7 also the recipe), so every open starts fresh. With an `entry` it is „Eintrag bearbeiten“ (#668):
// plan and recipe are read-only, servings, text, day and slot change (a move lands at the end), and it deletes.
import { useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SheetClose,
  Spinner,
} from '@postxl/ui-components'
import { Minus, Plus } from 'lucide-react'
import { Link } from 'react-router'
import { ApiError, foodly } from '../../api'
import type {
  Group,
  MealPlanEntry,
  MealPlanEntryInput,
  MealPlanEntryPatch,
  MealSlotId,
  Recipe,
} from '../../api/protocol'
import { hasPortions } from '../../api/views'
import { stepServings } from '../../cook/size'
import { useFocusOnOpen } from '../../hooks/useFocusOnOpen'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { useSlideOut } from '../../hooks/useSlideOut'
import { errorMessage } from '../../lib/errorMessage'
import { localISODate, parseISODate } from '../../planner/dates'
import { slotNamed, slotsOfPlan } from '../../planner/slots'
import type { useMealSlots } from '../../planner/usePlanEntries'
import type { PlanTarget } from '../../planner/urlState'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { TagText } from '../TagText'
import { Segment } from '../list/Segment'
import { DayField } from './DayField'
import { DeleteEntryButton } from './DeleteEntryButton'
import { PlanFilter } from './PlanFilter'
import { RecipePicker } from './RecipePicker'
import { SlotLabel } from './SlotLabel'

const TITLE = 'Einplanen'
const DESCRIPTION = 'Rezept oder Freitext für einen Tag und eine Mahlzeit einplanen'
const EDIT_TITLE = 'Eintrag bearbeiten'
const EDIT_DESCRIPTION = 'Portionen, Text, Tag oder Mahlzeit ändern oder den Eintrag löschen'
export const ENTRY_GONE = 'Eintrag wurde inzwischen entfernt'
export const TEXT_MAX = 120
export const NOT_VISIBLE_TO_GROUP = 'Nicht alle in der Gruppe sehen dieses Rezept. Teile es zuerst mit der Gruppe.'
export const SLOT_GONE = 'Diese Mahlzeit gibt es nicht mehr. Wähle eine andere.'
export const NOT_VISIBLE = 'Du siehst dieses Rezept nicht mehr.'

/** `slot`: the name of the slot; without one the plan's last. */
export type PlanEntryPreset = { date: Date; slot?: string; plan: PlanTarget; recipe?: Recipe }
export type SlotsRequest = ReturnType<typeof useMealSlots>

// The select's value for „Ohne Slot“: Radix takes no empty one.
const NO_SLOT = 'none'

type Kind = 'recipe' | 'text'

// The dialog opens either to plan (a preset) or to edit one entry.
export type PlanEntryTarget =
  | { preset: PlanEntryPreset; entry?: undefined }
  | { entry: MealPlanEntry; preset?: undefined }

function usePlanEntryDraft(
  target: PlanEntryTarget,
  { data: slots, reload: reloadSlots }: SlotsRequest,
  onSaved: (entry: MealPlanEntry, place: string | undefined) => void,
  onGone: () => void,
) {
  const { entry } = target
  const start = entry
    ? { date: parseISODate(entry.date) ?? new Date(), slot: undefined, plan: entry.groupId ?? ('me' as const) }
    : target.preset
  const [kind, setKind] = useState<Kind>(entry && entry.recipe === null ? 'text' : 'recipe')
  const [recipe, setRecipeState] = useState<Recipe | null>(target.preset?.recipe ?? null)
  // Set by hand; undefined: not touched for this recipe, so the slot's standard counts, else the recipe's size (#850).
  const [ownServings, setServings] = useState<number | null>()
  const [text, setText] = useState(entry?.text ?? '')
  const [date, setDate] = useState(start.date)
  // A preset and another plan's slot count by name, whenever the slots arrive; a chosen one by id, so it survives a new
  // name, and one that is gone leaves the field empty instead of becoming another.
  const [choice, setChoice] = useState<{ name: string } | { id: MealSlotId | null } | null>(
    start.slot === undefined ? null : { name: start.slot },
  )
  const [plan, setPlan] = useState<PlanTarget>(start.plan)
  const planSlots = slotsOfPlan(slots ?? [], plan)
  const byId = (id: MealSlotId | null) => (id === null ? null : planSlots.find((s) => s.id === id))
  // null: „Ohne Slot“; undefined: none to show (yet), so one has to be chosen.
  const slot =
    choice === null
      ? entry
        ? byId(entry.slotId)
        : planSlots[planSlots.length - 1]
      : 'id' in choice
        ? byId(choice.id)
        : (slotNamed(planSlots, choice.name) ?? planSlots[0])
  const recipeServings = portionsOf(recipe)
  const presetServings = entry ? entry.servings : recipeServings && (slot?.defaultServings ?? recipeServings)
  const servings = ownServings === undefined ? presetServings : ownServings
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
    setServings(undefined)
    setError(null)
  }
  // A group's list only holds the recipes shared with it (filters.group), so a recipe chosen for oneself may not be
  // plannable there: the choice starts over instead of failing with the 422 on save. A preset recipe (from the recipe
  // itself, P7) is the point of the dialog and stays; the 422 explains a group that can't see it.
  const fixedRecipe = target.preset?.recipe !== undefined
  const choosePlan = (next: PlanTarget) => {
    if (next !== plan && next !== 'me' && !fixedRecipe) setRecipe(null)
    if (slot !== undefined) setChoice(slot ? { name: slot.name } : { id: null })
    setPlan(next)
    setError(null)
  }

  const textValid = trimmed.length > 0 && trimmed.length <= TEXT_MAX
  // An edit sends only what changed; with nothing changed there is nothing to save.
  const patch: MealPlanEntryPatch = {}
  if (entry) {
    const iso = localISODate(date)
    if (iso !== entry.date) patch.date = iso
    const slotId = slot ? slot.id : slot
    if (slotId !== undefined && slotId !== entry.slotId) patch.slotId = slotId
    if (entry.recipe === null && trimmed !== entry.text) patch.text = trimmed
    if (entry.recipe !== null && servings !== entry.servings) patch.servings = servings
  }
  const canSave = entry
    ? // A chosen slot that is gone has to be replaced first.
      (choice === null || slot !== undefined) && Object.keys(patch).length > 0 && (entry.recipe !== null || textValid)
    : slot !== undefined && (kind === 'recipe' ? recipe !== null : textValid)

  const save = (): Promise<MealPlanEntry> => {
    if (entry) return foodly.mealPlan.update(entry.id, patch)
    const where = { date: localISODate(date), slotId: slot?.id ?? null, ...(plan === 'me' ? {} : { groupId: plan }) }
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
      onSaved(await save(), slot === null ? 'Überlegung' : slot?.name)
    } catch (err) {
      if (entry && err instanceof ApiError && err.status === 404) onGone()
      else if (slot && err instanceof ApiError && err.code === 'SLOT_NOT_IN_PLAN') {
        // Deleted meanwhile: the fresh list no longer has it, so another one has to be chosen.
        setChoice({ id: slot.id })
        reloadSlots()
        setError(SLOT_GONE)
      } else
        setError(
          err instanceof ApiError && err.code === 'RECIPE_NOT_VISIBLE_TO_GROUP'
            ? NOT_VISIBLE_TO_GROUP
            : err instanceof ApiError && err.code === 'RECIPE_NOT_VISIBLE'
              ? NOT_VISIBLE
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
    presetServings,
    setServings: changed<number>(setServings),
    text,
    setText: changed(setText),
    date,
    setDate: changed(setDate),
    planSlots,
    slot,
    // Radix also reports '' when the options change under the value; only a real choice counts.
    setSlotId: (id: string) => {
      if (id === '') return
      setChoice({ id: id === NO_SLOT ? null : Number(id) })
      setError(null)
    },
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
  groups: knownGroups,
  slots,
  onCloseAutoFocus,
  ...target
}: {
  open: boolean
  onClose: () => void
  /** `place`: the slot's name or „Überlegung“, for the toast. */
  onSaved: (entry: MealPlanEntry, place: string | undefined) => void
  /** Edit only: the entry was deleted. */
  onDeleted?: () => void
  /** Edit only: the server no longer knows the entry (404 on save or delete). */
  onGone?: () => void
  groups: Group[]
  /** The slots of all the user's plans. */
  slots: SlotsRequest
  /** Where focus goes on close, when the opener is gone (a menu item). */
  onCloseAutoFocus?: (e: Event) => void
} & PlanEntryTarget) {
  const isDesktop = useIsDesktop()
  const firstFieldRef = useRef<HTMLInputElement>(null)
  const gone = onGone ?? onClose
  const draft = usePlanEntryDraft(target, slots, onSaved, gone)
  // The groups may be missing (still loading, failed) while a slot of theirs was tapped: nobody plans for a group without
  // seeing it (#847).
  const presetPlan = target.preset?.plan
  const groups =
    typeof presetPlan === 'number' && !knownGroups.some((g) => g.id === presetPlan)
      ? [...knownGroups, { id: presetPlan, name: 'Gruppe', owner: 0, members: [] }]
      : knownGroups
  const title = target.entry ? EDIT_TITLE : TITLE
  const description = target.entry ? EDIT_DESCRIPTION : DESCRIPTION

  const { leaving, leave } = useSlideOut()
  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !draft.pending) leave(onClose)
  }

  const onOpenAutoFocus = useFocusOnOpen(firstFieldRef)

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
    <PlanEntryFields
      draft={draft}
      groups={groups}
      slots={slots}
      firstFieldRef={firstFieldRef}
      inlineCalendar={!isDesktop}
    />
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
    <BottomSheetRoot open={open && !leaving} onOpenChange={onOpenChange}>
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
    </BottomSheetRoot>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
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
  slots,
  firstFieldRef,
  inlineCalendar,
}: {
  draft: Draft
  groups: Group[]
  slots: SlotsRequest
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
        {slots.status === 'error' ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span role="alert">Die Mahlzeiten konnten nicht geladen werden.</span>
            <Button type="button" variant="outline" size="sm" className="touch:h-10" onClick={slots.reload}>
              Erneut versuchen
            </Button>
          </div>
        ) : (
          <Select
            value={draft.slot === null ? NO_SLOT : draft.slot ? String(draft.slot.id) : ''}
            onValueChange={draft.setSlotId}
          >
            <SelectTrigger
              aria-label="Mahlzeit"
              className="w-full text-left touch:h-10"
              disabled={slots.status === 'loading'}
            >
              <SelectValue placeholder={slots.status === 'loading' ? 'Lädt …' : 'Mahlzeit wählen'} />
            </SelectTrigger>
            <SelectContent>
              {draft.planSlots.map((s) => (
                <SelectItem key={s.id} value={String(s.id)} className="touch:min-h-10">
                  <SlotLabel name={s.name} look={s} />
                </SelectItem>
              ))}
              <SelectItem value={NO_SLOT} className="touch:min-h-10">
                Ohne Slot
              </SelectItem>
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label="Plan">
        {entry ? (
          <span className="text-sm">
            {entry.groupId === null ? 'Ich' : (groups.find((g) => g.id === entry.groupId)?.name ?? 'Gruppe')}
          </span>
        ) : (
          <PlanFilter value={draft.plan} groups={groups} onChange={draft.setPlan} />
        )}
      </Field>

      {draft.kind === 'recipe' && showServings && draft.servings !== null && (
        <Field label="Portionen">
          <ServingsStepper
            value={draft.servings}
            base={draft.presetServings ?? 1}
            onChange={(n) => draft.setServings(n)}
          />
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

export function ServingsStepper({
  value,
  base,
  onChange,
}: {
  value: number
  base: number
  onChange: (n: number) => void
}) {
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
