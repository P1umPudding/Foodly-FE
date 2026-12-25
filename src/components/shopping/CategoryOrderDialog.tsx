// „Kategorien sortieren“ (#857): the order of one list's areas, by grip or with „Nach oben“/„Nach unten“ like „Meine
// Kategorien“. The order is a draft of its own until „Speichern“, so an answer from the polling doesn't touch it. Dialog on
// the desktop, bottom sheet on the phone; the caller keys it per opening.
import { useCallback, useId, useRef, useState, type ReactNode } from 'react'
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
  SheetClose,
  Spinner,
  cn,
  toast,
} from '@postxl/ui-components'
import { ArrowDown, ArrowUp, GripVertical, MoreHorizontal, RotateCcw } from 'lucide-react'
import { ApiError, foodly } from '../../api'
import type { IngredientCategory, ShoppingList } from '../../api/protocol'
import { INGREDIENT_CATEGORIES, INGREDIENT_CATEGORY_LABELS } from '../../catalog/ingredientCategories'
import { useFlip } from '../../hooks/useFlip'
import { focusContainer } from '../../hooks/useFocusOnOpen'
import { useGripReorder } from '../../hooks/useGripReorder'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { useStillOpen } from '../../hooks/useStillOpen'
import { errorMessage } from '../../lib/errorMessage'
import { moveCategory } from '../../lib/moveCategory'
import { categoryOrder } from '../../shopping/items'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { ResponsiveMenu } from '../ResponsiveMenu'
import { TriggerButton } from '../TriggerButton'

const TITLE = 'Kategorien sortieren'
const DESCRIPTION = 'Reihenfolge der Kategorien in dieser Einkaufsliste'
const isDefault = (order: IngredientCategory[]) => order.every((c, k) => c === INGREDIENT_CATEGORIES[k])

export function CategoryOrderDialog({
  open,
  onClose,
  list,
  onSaved,
  onGone,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  list: ShoppingList
  onSaved: (list: ShoppingList) => void
  /** The server no longer knows the list. */
  onGone: () => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const isDesktop = useIsDesktop()
  const offline = useOffline()
  const offlineHintId = useId()
  const [initial] = useState(() => categoryOrder(list))
  const [order, setOrder] = useState(initial)
  // What „Speichern“ sends, also when it lands a drop itself. null: nothing moved, so nothing is sent, which would undo
  // what another member has sorted meanwhile.
  const draft = useRef<IngredientCategory[] | null>(null)
  const edit = (next: IngredientCategory[]) => {
    draft.current = next
    setOrder(next)
  }
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  const stillOpen = useStillOpen(open)
  // The nonce re-announces an identical text.
  const [announcement, setAnnouncement] = useState({ text: '', nonce: 0 })
  const announce = (text: string) => setAnnouncement((a) => ({ text, nonce: a.nonce + 1 }))

  const change = (next: IngredientCategory[], moved: IngredientCategory) => {
    if (inFlight.current) return
    edit(next)
    announce(`${INGREDIENT_CATEGORY_LABELS[moved]} ist jetzt an Position ${next.indexOf(moved) + 1} von ${next.length}`)
  }
  const drag = useGripReorder(order, change)
  const listRef = useRef<HTMLUListElement | null>(null)
  // Radix mounts the content a render later; this one more gives useFlip the rows' places before the first move.
  const [, setMounted] = useState(false)
  const mountList = useCallback((el: HTMLUListElement | null) => {
    listRef.current = el
    setMounted(el !== null)
  }, [])
  useFlip(listRef, order, drag.dropping)

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !pending) onClose()
  }

  const save = async () => {
    // The sheet still takes taps while it slides out.
    if (!open || inFlight.current || offline) return
    drag.land()
    const next = draft.current
    if (!next) return onClose()
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      onSaved(await foodly.shopping.setCategoryOrder(list.id, isDefault(next) ? null : next))
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) onGone()
      else {
        const message = errorMessage(err, 'Speichern fehlgeschlagen')
        if (!stillOpen.current) toast.error(`„${list.name}“ wurde nicht sortiert: ${message}`)
        setError(message)
      }
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  const rows = (
    <>
      {list.groupId !== null && (
        <p className="mb-2 text-sm text-muted-foreground">Gilt für alle Mitglieder der Gruppe.</p>
      )}
      {/* relative: the rows' offsetTop, which the slide animation measures, counts from the list. */}
      <ul
        ref={mountList}
        aria-label="Kategorien"
        className={cn('relative', drag.draggingId !== null && 'select-none [&_*]:cursor-grabbing')}
      >
        {order.map((category, k) => {
          const label = INGREDIENT_CATEGORY_LABELS[category]
          return (
            <li
              key={category}
              data-flip-key={category}
              className={cn(
                'flex h-10 items-center gap-2 rounded-sm bg-background touch:h-11',
                drag.draggingId === null && 'hover:bg-hover',
                drag.rowClass(category),
                drag.draggingId === category && 'relative z-10 shadow-lg',
              )}
            >
              {/* Pointer only, so not a button: the keyboard sorts with „Nach oben/Nach unten“ in the ⋯ menu. */}
              <div
                aria-hidden
                data-testid="category-grip"
                data-vaul-no-drag
                className={cn(
                  'flex size-8 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground select-none [-webkit-touch-callout:none] touch:size-10',
                  pending && 'invisible',
                )}
                {...drag.gripProps(category)}
              >
                <GripVertical className="size-4" />
              </div>
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
              <ResponsiveMenu
                title={label}
                tooltip="Verschieben"
                trigger={
                  <TriggerButton
                    variant="ghost"
                    size="iconSm"
                    className="shrink-0 touch:size-10"
                    disabled={pending}
                    aria-label={`„${label}“ verschieben`}
                  >
                    <MoreHorizontal aria-hidden className="size-4" />
                  </TriggerButton>
                }
                items={[
                  ...(k > 0
                    ? [
                        {
                          label: 'Nach oben',
                          icon: ArrowUp,
                          onSelect: () => change(moveCategory(order, category, -1), category),
                        },
                      ]
                    : []),
                  ...(k < order.length - 1
                    ? [
                        {
                          label: 'Nach unten',
                          icon: ArrowDown,
                          onSelect: () => change(moveCategory(order, category, 1), category),
                        },
                      ]
                    : []),
                ]}
              />
            </li>
          )
        })}
      </ul>
      <p role="status" aria-live="polite" className="sr-only">
        <span key={announcement.nonce}>{announcement.text}</span>
      </p>
    </>
  )

  const notices = (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="gap-1.5 self-start touch:h-10"
        disabled={pending}
        onClick={() => {
          edit([...INGREDIENT_CATEGORIES])
          announce('Standard-Reihenfolge eingesetzt')
        }}
      >
        <RotateCcw aria-hidden className="size-4" />
        Standard wiederherstellen
      </Button>
      {offline && (
        <p id={offlineHintId} className="text-sm text-muted-foreground">
          Speichern ist offline nicht möglich.
        </p>
      )}
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </>
  )

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const buttons = (Close: typeof DialogClose | typeof SheetClose): ReactNode => (
    <>
      <Button asChild variant="outline" className="touch:h-10">
        <Close disabled={pending}>Abbrechen</Close>
      </Button>
      {/* aria-disabled instead of disabled keeps the focus on the button while saving or offline. */}
      <Button
        type="button"
        aria-disabled={pending || offline || undefined}
        aria-describedby={offline ? offlineHintId : undefined}
        className="gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        onClick={() => void save()}
      >
        {pending && <Spinner className="size-4" />}
        Speichern
      </Button>
    </>
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={focusContainer}
          onCloseAutoFocus={onCloseAutoFocus}
          className="flex max-h-[85dvh] flex-col gap-4 outline-none sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>{TITLE}</DialogTitle>
            <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
          </DialogHeader>
          <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2">{rows}</div>
          <div className="flex flex-col gap-3">
            {notices}
            <DialogFooter>{buttons(DialogClose)}</DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    // Once something is moved only the grip drags, or a swipe meant for scrolling would drop the new order.
    <BottomSheetRoot open={open} onOpenChange={onOpenChange} handleOnly={order !== initial}>
      <BottomSheet
        title={TITLE}
        description={DESCRIPTION}
        onOpenAutoFocus={focusContainer}
        onCloseAutoFocus={onCloseAutoFocus}
        // With the notices: at the end of the scroll region a failed save could go unseen.
        footer={
          <div className="flex flex-col gap-2 border-t px-4 py-3">
            {notices}
            <div className="flex justify-end gap-2">{buttons(SheetClose)}</div>
          </div>
        }
      >
        {rows}
      </BottomSheet>
    </BottomSheetRoot>
  )
}
