// „Slots verwalten“ (#848): one plan's slots, sorted by grip or with „Nach oben“/„Nach unten“ like „Meine Kategorien“,
// added, edited and deleted (#849) in a form that takes the list's place. Every change goes out at once. Dialog on the desktop, bottom
// sheet on the phone; the caller mounts it per opening.
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react'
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
  cn,
  toast,
} from '@postxl/ui-components'
import { ArrowDown, ArrowUp, GripVertical, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { ApiError } from '../../api'
import { MEAL_SLOTS_MAX } from '../../api/mealPlan'
import type { Group, MealSlot, MealSlotId } from '../../api/protocol'
import { useFlip } from '../../hooks/useFlip'
import { focusContainer } from '../../hooks/useFocusOnOpen'
import { useGripReorder } from '../../hooks/useGripReorder'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { useSlideOut } from '../../hooks/useSlideOut'
import { useStillOpen } from '../../hooks/useStillOpen'
import { errorMessage, userErrorText } from '../../lib/errorMessage'
import { moveCategory } from '../../lib/moveCategory'
import { slotsOfPlan } from '../../planner/slots'
import type { PlanTarget } from '../../planner/urlState'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { ResponsiveMenu } from '../ResponsiveMenu'
import { ErrorState } from '../StateCard'
import { TriggerButton } from '../TriggerButton'
import { Field, type SlotsRequest } from './PlanEntryDialog'
import { PlanFilter } from './PlanFilter'
import { LAST_SLOT, SlotDelete } from './SlotDelete'
import { SlotForm, TOO_MANY } from './SlotForm'
import { SlotLabel } from './SlotLabel'

const DESCRIPTION = 'Die Slots eines Plans anlegen, bearbeiten und sortieren'
const CHANGED = 'Die Slots wurden inzwischen geändert, die Liste wird neu geladen. Bitte sortiere noch einmal.'
const GONE = 'Diesen Slot gibt es nicht mehr, die Liste wird neu geladen.'

export function SlotsDialog({
  open,
  onClose,
  onEntriesChanged,
  slots,
  groups,
  plan: initialPlan,
  returnFocusTo,
}: {
  open: boolean
  onClose: () => void
  /** Entries went with a slot, or into another one: load both again. */
  onEntriesChanged: () => void
  slots: SlotsRequest
  groups: Group[]
  plan: PlanTarget
  /** It opens from a menu entry that is gone on close; focus goes back here (the menu's ⋯). */
  returnFocusTo: RefObject<HTMLElement | null>
}) {
  const isDesktop = useIsDesktop()
  const offline = useOffline()
  const offlineHintId = useId()
  const fullHintId = useId()
  const lastHintId = useId()
  const [plan, setPlan] = useState(initialPlan)
  // null: the list. `slot` null: a new one.
  const [form, setForm] = useState<{ slot: MealSlot | null; deleting?: boolean } | null>(null)
  const [saving, setSaving] = useState(false)
  // `plan`: the one it is about; another one may be shown by now.
  const [notice, setNotice] = useState<{ plan: PlanTarget; text: string } | null>(null)
  const stillOpen = useStillOpen(open)
  // The nonce re-announces an identical text.
  const [announcement, setAnnouncement] = useState({ text: '', nonce: 0 })
  const announce = (text: string) => setAnnouncement((a) => ({ text, nonce: a.nonce + 1 }))

  const planSlots = slotsOfPlan(slots.data ?? [], plan)
  const ids = planSlots.map((s) => s.id)
  const full = planSlots.length >= MEAL_SLOTS_MAX

  const reorder = (next: MealSlotId[], moved: MealSlotId) => {
    if (offline) return
    setNotice(null)
    const name = planSlots.find((s) => s.id === moved)?.name ?? ''
    announce(`${name} ist jetzt an Position ${next.indexOf(moved) + 1} von ${next.length}`)
    slots.reorder(plan, next).catch((err: unknown) => {
      const text =
        err instanceof ApiError && err.code === 'SLOTS_CHANGED'
          ? CHANGED
          : `Reihenfolge nicht gespeichert: ${errorMessage(err, 'Bitte versuche es noch einmal.')}`
      // The alert speaks for itself, so the stale position goes.
      announce('')
      if (stillOpen.current) setNotice({ plan, text })
      else toast.error(text)
    })
  }
  const drag = useGripReorder(ids, reorder)
  const listRef = useRef<HTMLUListElement | null>(null)
  // Radix mounts the content a render later; this one more gives useFlip the rows' places before the first move.
  const [, setMounted] = useState(false)
  const mountList = useCallback((el: HTMLUListElement | null) => {
    listRef.current = el
    setMounted(el !== null)
  }, [])
  useFlip(listRef, ids, drag.dropping)

  // Back from the form: to the slot's ⋯, or to „Slot hinzufügen“ if it has none.
  const addButton = useRef<HTMLButtonElement>(null)
  const menuTriggers = useRef(new Map<MealSlotId, HTMLButtonElement>())
  const focusAfterForm = useRef<{ id: MealSlotId | undefined } | null>(null)
  const openForm = (slot: MealSlot | null, deleting = false) => {
    setNotice(null)
    setForm({ slot, deleting })
    // Its count of entries may be old.
    if (deleting) slots.reload()
  }
  const closeForm = (gone = false) => {
    focusAfterForm.current = { id: gone ? undefined : form?.slot?.id }
    setForm(null)
  }
  useEffect(() => {
    const target = focusAfterForm.current
    if (form || !target) return
    focusAfterForm.current = null
    const trigger = target.id === undefined ? undefined : menuTriggers.current.get(target.id)
    ;(trigger ?? addButton.current)?.focus()
  }, [form])

  const onSaved = (saved: MealSlot) => {
    slots.change((all) =>
      all.some((s) => s.id === saved.id) ? all.map((s) => (s.id === saved.id ? saved : s)) : [...all, saved],
    )
    slots.reload()
    announce(`${saved.name} gespeichert`)
    closeForm()
  }
  const onDeleted = ({ id, name }: MealSlot) => {
    slots.change((all) => all.filter((s) => s.id !== id))
    onEntriesChanged()
    announce(`${name} gelöscht`)
    closeForm(true)
  }
  const onGone = () => {
    slots.reload()
    setNotice({ plan, text: GONE })
    closeForm(true)
  }

  const { leaving, leave } = useSlideOut()
  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !saving) leave(onClose)
  }
  // Escape leaves the form first, then the dialog.
  const onEscapeKeyDown = (e: KeyboardEvent) => {
    if (!form) return
    e.preventDefault()
    if (!saving) closeForm()
  }
  const onCloseAutoFocus = (e: Event) => {
    e.preventDefault()
    returnFocusTo.current?.focus()
  }

  const list = (
    <div className="flex flex-col gap-3">
      <Field label="Plan">
        <PlanFilter
          value={plan}
          groups={groups}
          onChange={(p) => {
            setPlan(p)
            setNotice(null)
          }}
        />
      </Field>
      {plan !== 'me' && <p className="text-sm text-muted-foreground">Gilt für alle Mitglieder der Gruppe.</p>}
      {offline && (
        <p id={offlineHintId} className="text-sm text-muted-foreground">
          Slots verwalten ist offline nicht möglich.
        </p>
      )}
      {notice?.plan === plan && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      )}
      {slots.status === 'loading' && (
        <p role="status" className="py-2 text-sm text-muted-foreground">
          Lädt …
        </p>
      )}
      {slots.status === 'error' && (
        <ErrorState
          compact
          title="Slots konnten nicht geladen werden"
          description={userErrorText(slots.error)}
          onRetry={slots.reload}
        />
      )}
      {slots.status === 'ready' && (
        <>
          {/* relative: the rows' offsetTop, which the slide animation measures, counts from the list. */}
          <ul
            key={plan}
            ref={mountList}
            aria-label="Slots"
            className={cn('relative', drag.draggingId !== null && 'select-none [&_*]:cursor-grabbing')}
          >
            {planSlots.map((slot, k) => (
              <li
                key={slot.id}
                data-flip-key={slot.id}
                className={cn(
                  'flex min-h-10 items-center gap-2 rounded-sm bg-background touch:min-h-11',
                  drag.draggingId === null && 'hover:bg-hover',
                  drag.rowClass(slot.id),
                  drag.draggingId === slot.id && 'relative z-10 shadow-lg',
                )}
              >
                {/* Pointer only, so not a button: the keyboard sorts with „Nach oben/Nach unten“ in the ⋯ menu. */}
                <div
                  aria-hidden
                  data-testid="slot-grip"
                  data-vaul-no-drag
                  className={cn(
                    'flex size-8 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground select-none [-webkit-touch-callout:none] touch:size-10',
                    (planSlots.length < 2 || (offline && drag.draggingId === null)) && 'invisible',
                  )}
                  {...drag.gripProps(slot.id)}
                >
                  <GripVertical className="size-4" />
                </div>
                <SlotLabel name={slot.name} look={slot} className="flex-1 text-sm font-medium" />
                <ResponsiveMenu
                  title={slot.name}
                  tooltip="Aktionen"
                  trigger={
                    <TriggerButton
                      ref={(el) => {
                        if (el) menuTriggers.current.set(slot.id, el)
                        else menuTriggers.current.delete(slot.id)
                      }}
                      variant="ghost"
                      size="iconSm"
                      className="shrink-0 touch:size-10"
                      aria-label={`Aktionen für „${slot.name}“`}
                    >
                      <MoreHorizontal aria-hidden className="size-4" />
                    </TriggerButton>
                  }
                  items={[
                    // The form places the focus itself, a move leaves it on this ⋯.
                    {
                      label: 'Bearbeiten',
                      icon: Pencil,
                      disabled: offline,
                      onSelect: () => openForm(slot),
                      focus: 'self',
                    },
                    ...(k > 0
                      ? [
                          {
                            label: 'Nach oben',
                            icon: ArrowUp,
                            disabled: offline,
                            onSelect: () => reorder(moveCategory(ids, slot.id, -1), slot.id),
                          },
                        ]
                      : []),
                    ...(k < planSlots.length - 1
                      ? [
                          {
                            label: 'Nach unten',
                            icon: ArrowDown,
                            disabled: offline,
                            onSelect: () => reorder(moveCategory(ids, slot.id, 1), slot.id),
                          },
                        ]
                      : []),
                    {
                      label: 'Löschen',
                      icon: Trash2,
                      destructive: true,
                      disabled: offline,
                      blocked: planSlots.length === 1,
                      describedBy: planSlots.length === 1 ? lastHintId : undefined,
                      onSelect: () => openForm(slot, true),
                      focus: 'self',
                    },
                  ]}
                  note={
                    planSlots.length === 1 && (
                      <p id={lastHintId} className="px-2 py-1.5 text-xs text-muted-foreground">
                        {LAST_SLOT}
                      </p>
                    )
                  }
                />
              </li>
            ))}
          </ul>
          {/* aria-disabled, not disabled: focus falls back to this button when the form closes, and the reason is read out. */}
          <TriggerButton
            ref={addButton}
            variant="outline"
            size="sm"
            className="gap-1.5 self-start touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            aria-disabled={offline || full || undefined}
            aria-describedby={offline ? offlineHintId : full ? fullHintId : undefined}
            onClick={() => {
              if (!offline && !full) openForm(null)
            }}
          >
            <Plus aria-hidden className="size-4" />
            Slot hinzufügen
          </TriggerButton>
          {full && (
            <p id={fullHintId} className="text-sm text-muted-foreground">
              {TOO_MANY}
            </p>
          )}
        </>
      )}
    </div>
  )

  const deleting = form?.deleting ? form.slot : null
  const title = !form
    ? 'Slots verwalten'
    : deleting
      ? `„${deleting.name}“ löschen?`
      : form.slot
        ? 'Slot bearbeiten'
        : 'Slot hinzufügen'
  const content = (
    <>
      {deleting ? (
        <SlotDelete
          // As loaded last: its count may have changed since the menu was opened.
          slot={planSlots.find((s) => s.id === deleting.id) ?? deleting}
          planSlots={planSlots}
          offline={offline}
          send={slots.run}
          onPendingChange={setSaving}
          onDeleted={() => onDeleted(deleting)}
          onStale={slots.reload}
          onGone={onGone}
          onCancel={() => closeForm()}
        />
      ) : form ? (
        <SlotForm
          slot={form.slot}
          plan={plan}
          planSlots={planSlots}
          offline={offline}
          onPendingChange={setSaving}
          onSaved={onSaved}
          send={slots.run}
          onConflict={slots.reload}
          onGone={onGone}
          onCancel={() => closeForm()}
        />
      ) : (
        list
      )}
      <p role="status" aria-live="polite" className="sr-only">
        <span key={announcement.nonce}>{announcement.text}</span>
      </p>
    </>
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Fertig“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={focusContainer}
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={onEscapeKeyDown}
          className="flex max-h-[85dvh] flex-col gap-4 outline-none sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
          </DialogHeader>
          <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-1">{content}</div>
          {!form && (
            <DialogFooter>
              <Button asChild>
                <DialogClose>Fertig</DialogClose>
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    )
  }
  return (
    // With the form open only the grip drags, or a swipe meant for scrolling would drop the draft.
    <BottomSheetRoot open={open && !leaving} onOpenChange={onOpenChange} handleOnly={form !== null}>
      <BottomSheet
        title={title}
        description={DESCRIPTION}
        onOpenAutoFocus={focusContainer}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={onEscapeKeyDown}
      >
        {content}
      </BottomSheet>
    </BottomSheetRoot>
  )
}
