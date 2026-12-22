// „Neue Liste“ (name and whose list it is) and „Liste umbenennen“, in the shell of GroupEditDialog: dialog on the
// desktop, bottom sheet on the phone. Whose list it is can't change later. The caller keys it per opening.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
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
  Sheet,
  SheetClose,
  Spinner,
  toast,
} from '@postxl/ui-components'
import { ApiError, foodly } from '../../api'
import { SHOPPING_LIST_NAME_MAX } from '../../api/shopping'
import type { Group, ShoppingList } from '../../api/protocol'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import type { RequestState } from '../../hooks/useRequest'
import { errorMessage } from '../../lib/errorMessage'
import { nameProblem, type NameProblem } from '../../shopping/lists'
import { BottomSheet } from '../BottomSheet'
import { Field } from '../planner/PlanEntryDialog'
import { PlanFilter } from '../planner/PlanFilter'

const NAME_ERRORS: Record<NameProblem, string> = {
  empty: 'Gib der Liste einen Namen.',
  tooLong: `Höchstens ${SHOPPING_LIST_NAME_MAX} Zeichen.`,
}

export function ShoppingListDialog({
  open,
  onClose,
  list,
  groups,
  onSaved,
  onGone,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  /** null: create a new one */
  list: Pick<ShoppingList, 'id' | 'name'> | null
  groups: RequestState<Group[]> & { reload: () => void }
  onSaved: (list: ShoppingList) => void
  /** Rename only: the server no longer knows the list. */
  onGone?: () => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const isDesktop = useIsDesktop()
  const coarse = useCoarsePointer()
  const offline = useOffline()
  const nameId = useId()
  const nameErrorId = useId()
  const offlineHintId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(list?.name ?? '')
  // „Too long“ shows while typing, an empty name only after leaving the field or trying to save.
  const [touched, setTouched] = useState(false)
  const [owner, setOwner] = useState<'me' | number>('me')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)
  // Browser Back closes the dialog even mid-request (Shopping); a failure then needs a toast to be seen.
  const isOpen = useRef(open)
  useEffect(() => {
    isOpen.current = open
  }, [open])
  const problem = nameProblem(name)
  const shownProblem = problem === 'tooLong' || touched ? problem : null
  const title = list ? 'Liste umbenennen' : 'Neue Liste'
  const description = list ? 'Name der Einkaufsliste ändern' : 'Name der Einkaufsliste und für wen sie ist'

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !pending) onClose()
  }

  // Touch focuses the container, so the keyboard stays shut (#639).
  const onOpenAutoFocus = (e: Event) => {
    e.preventDefault()
    if (coarse) (e.target as HTMLElement | null)?.focus()
    else nameRef.current?.focus()
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (inFlight.current || offline) return
    if (problem) {
      setTouched(true)
      nameRef.current?.focus()
      return
    }
    inFlight.current = true
    setPending(true)
    setError(null)
    const trimmed = name.trim()
    try {
      const saved = list
        ? await foodly.shopping.rename(list.id, trimmed)
        : await foodly.shopping.create({ name: trimmed, ...(owner === 'me' ? {} : { groupId: owner }) })
      onSaved(saved)
    } catch (err) {
      if (list && err instanceof ApiError && err.status === 404) onGone?.()
      else {
        const message =
          err instanceof ApiError && err.status === 404
            ? 'Diese Gruppe gibt es nicht mehr.'
            : errorMessage(err, 'Speichern fehlgeschlagen')
        if (!isOpen.current) toast.error(`„${list?.name ?? trimmed}“ wurde nicht gespeichert: ${message}`)
        setError(message)
      }
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  const fields = (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={nameId}>Name</Label>
        <Input
          ref={nameRef}
          id={nameId}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => setTouched(true)}
          autoComplete="off"
          placeholder="z. B. Wocheneinkauf"
          disabled={pending}
          aria-invalid={shownProblem !== null || undefined}
          aria-describedby={shownProblem ? nameErrorId : undefined}
          className="touch:h-10"
        />
        {shownProblem && (
          <p id={nameErrorId} className="text-sm text-destructive">
            {NAME_ERRORS[shownProblem]}
          </p>
        )}
      </div>
      {!list && groups.data && groups.data.length > 0 && (
        <Field label="Für">
          <PlanFilter
            label="Für"
            value={owner}
            groups={groups.data}
            withAll={false}
            onChange={(next) => setOwner(next === 'all' ? 'me' : next)}
          />
        </Field>
      )}
      {!list && groups.status === 'loading' && (
        <p className="text-sm text-muted-foreground">Gruppen werden geladen …</p>
      )}
      {!list && groups.status === 'error' && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <p>Gruppen konnten nicht geladen werden. Die Liste wäre nur für dich.</p>
          <Button type="button" variant="outline" size="sm" className="touch:h-10" onClick={groups.reload}>
            Erneut versuchen
          </Button>
        </div>
      )}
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
    </div>
  )

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const footer = (Close: typeof DialogClose | typeof SheetClose): ReactNode => (
    <>
      <Button asChild variant="outline" className="touch:h-10">
        <Close disabled={pending}>Abbrechen</Close>
      </Button>
      {/* aria-disabled instead of disabled keeps the focus on the button while saving or offline. */}
      <Button
        type="submit"
        aria-disabled={pending || offline || problem !== null || undefined}
        aria-describedby={offline ? offlineHintId : undefined}
        className="gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      >
        {pending && <Spinner className="size-4" />}
        {list ? 'Speichern' : 'Anlegen'}
      </Button>
    </>
  )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className="sm:max-w-md"
        >
          <form onSubmit={(e) => void submit(e)} className="flex min-h-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription className="sr-only">{description}</DialogDescription>
            </DialogHeader>
            {fields}
            <DialogFooter>{footer(DialogClose)}</DialogFooter>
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
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          {fields}
          <div className="flex justify-end gap-2">{footer(SheetClose)}</div>
        </form>
      </BottomSheet>
    </Sheet>
  )
}
