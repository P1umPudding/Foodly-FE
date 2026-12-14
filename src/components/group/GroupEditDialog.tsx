// „Neue Gruppe“ / „Gruppe bearbeiten“ (#481): name and members, in the same shell as CategoryEditDialog (dialog on the
// desktop, bottom sheet on the phone; design note in #480, „Ausblick #481“). The caller keys it per opening.
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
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
} from '@postxl/ui-components'
import { foodly } from '../../api'
import type { Group, UserId } from '../../api/protocol'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { BottomSheet } from '../BottomSheet'
import { PeoplePicker, type PickedPerson } from '../people/PeoplePicker'

export const GROUP_NAME_MAX = 60
// The backend's limit (422 beyond it); said here before the save instead of a generic error after it.
export const GROUP_MEMBERS_MAX = 50
const DESCRIPTION = 'Name und Mitglieder der Gruppe'
const NAME_MISSING = 'Gib der Gruppe einen Namen.'
const SAVE_FAILED = 'Speichern hat nicht geklappt. Bitte versuch es noch einmal.'

// Roles don't exist in a group; the picker just needs one.
const asPeople = (ids: UserId[]): PickedPerson[] => ids.map((id) => ({ id, role: 'viewer', initialRole: 'viewer' }))

export function GroupEditDialog({
  open,
  onClose,
  group,
  me,
  onSaved,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  // null: create a new one
  group: Group | null
  me: UserId
  onSaved: (group: Group) => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const isDesktop = useIsDesktop()
  const offline = useOffline()
  const nameId = useId()
  const nameErrorId = useId()
  const offlineHintId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(group?.name ?? '')
  const [nameError, setNameError] = useState(false)
  const [people, setPeople] = useState(() => asPeople(group?.members ?? []))
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  // State lags a fast double submit; the ref doesn't.
  const inFlight = useRef(false)
  const trimmed = name.trim()
  const tooMany = people.length > GROUP_MEMBERS_MAX
  const title = group ? 'Gruppe bearbeiten' : 'Neue Gruppe'

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !pending) onClose()
  }

  // The sheet's first focusable is its ✕, so focus the name explicitly in both variants (as CategoryEditDialog).
  const onOpenAutoFocus = (e: Event) => {
    e.preventDefault()
    nameRef.current?.focus()
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (inFlight.current || offline) return
    if (trimmed === '') {
      setNameError(true)
      nameRef.current?.focus()
      return
    }
    if (tooMany) return
    inFlight.current = true
    setPending(true)
    setFailed(false)
    const input = { name: trimmed, members: people.map((p) => p.id) }
    try {
      const saved = group ? await foodly.updateGroup(group.id, input) : await foodly.createGroup(input)
      inFlight.current = false
      setPending(false)
      onSaved(saved)
      onClose()
    } catch {
      inFlight.current = false
      setPending(false)
      setFailed(true)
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
          onChange={(e) => {
            setName(e.target.value)
            if (e.target.value.trim() !== '') setNameError(false)
          }}
          onBlur={() => setNameError(trimmed === '')}
          maxLength={GROUP_NAME_MAX}
          autoComplete="off"
          disabled={pending}
          aria-invalid={nameError || undefined}
          aria-describedby={nameError ? nameErrorId : undefined}
        />
        {nameError && (
          <p id={nameErrorId} className="text-sm text-destructive">
            {NAME_MISSING}
          </p>
        )}
      </div>
      <PeoplePicker
        owner={group?.owner ?? me}
        people={people}
        onChange={setPeople}
        roles={false}
        disabled={pending}
        listLabel="Mitglieder"
        listClassName={isDesktop ? 'max-h-64 overflow-y-auto' : undefined}
      />
      {tooMany && (
        <p role="alert" className="text-sm text-destructive">
          Eine Gruppe hat höchstens {GROUP_MEMBERS_MAX} Mitglieder.
        </p>
      )}
      {offline && (
        <p id={offlineHintId} className="text-sm text-muted-foreground">
          Speichern ist offline nicht möglich.
        </p>
      )}
      {failed && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{SAVE_FAILED}</AlertDescription>
        </Alert>
      )}
    </div>
  )

  // Button wraps the Close, not the other way round: the postxl Button doesn't forwardRef.
  const footer = (Close: typeof DialogClose | typeof SheetClose): ReactNode => (
    <>
      <Button asChild variant="outline">
        <Close disabled={pending}>Abbrechen</Close>
      </Button>
      {/* aria-disabled instead of disabled keeps the focus on the button while saving or offline. */}
      <Button
        type="submit"
        aria-disabled={pending || offline || tooMany || undefined}
        aria-describedby={offline ? offlineHintId : undefined}
        className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      >
        {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
        {group ? 'Speichern' : 'Erstellen'}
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
              <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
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
        scroll
        title={title}
        description={DESCRIPTION}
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
