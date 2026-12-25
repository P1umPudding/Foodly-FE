// The shell of every admin form (#603) and of the shopping list's items (#824, #826): dialog on the desktop, bottom
// sheet on the phone, like GroupEditDialog. The caller keys it per opening and keeps the form state; this only lays out fields, the save error and the footer.
import { useId, type FormEvent, type ReactNode } from 'react'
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
  SheetClose,
} from '@postxl/ui-components'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { focusContainer } from '../../hooks/useFocusOnOpen'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'

export function AdminFormDialog({
  open,
  onClose,
  title,
  description,
  submitLabel,
  cancelLabel = 'Abbrechen',
  pending,
  error,
  onSubmit,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  local = false,
  submitDisabled = false,
  offlineHint = 'Speichern ist offline nicht möglich.',
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  // Read out with the title only; visible text belongs in the children.
  description: string
  // null: no submit, the footer only closes (a result shown once).
  submitLabel: string | null
  // „Fertig“ where each save leaves the form open for the next.
  cancelLabel?: string
  pending: boolean
  error: string | null
  onSubmit: () => void
  onOpenAutoFocus?: (e: Event) => void
  onCloseAutoFocus?: (e: Event) => void
  onEscapeKeyDown?: (e: KeyboardEvent) => void
  // Changes only this device's data (the catalog draft, #708): works offline too.
  local?: boolean
  // Nothing to submit yet (no recipe chosen, nothing ticked).
  submitDisabled?: boolean
  offlineHint?: string
  children: ReactNode
}) {
  const isDesktop = useIsDesktop()
  // Radix would pick the first field on a tablet, too, and with it the keyboard (#639).
  const touch = useCoarsePointer()
  const openAutoFocus = onOpenAutoFocus ?? (touch ? focusContainer : undefined)
  const offline = useOffline() && !local
  const offlineHintId = useId()
  const blocked = pending || offline || submitDisabled

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the save running behind a closed dialog.
    if (!next && !pending) onClose()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (submitLabel !== null && !blocked) onSubmit()
  }

  const body = (
    <>
      {children}
      {submitLabel !== null && offline && (
        <p id={offlineHintId} className="text-sm text-muted-foreground">
          {offlineHint}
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
  const footer = (Close: typeof DialogClose | typeof SheetClose) =>
    submitLabel === null ? (
      <Button asChild>
        <Close>Schließen</Close>
      </Button>
    ) : (
      <>
        <Button asChild variant="outline" className="touch:h-10">
          <Close disabled={pending}>{cancelLabel}</Close>
        </Button>
        {/* aria-disabled instead of disabled keeps the focus on the button while saving or offline. */}
        <Button
          type="submit"
          aria-disabled={blocked || undefined}
          aria-describedby={offline ? offlineHintId : undefined}
          className="gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
          {submitLabel}
        </Button>
      </>
    )

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={openAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={onEscapeKeyDown}
          className="sm:max-w-md"
        >
          <form noValidate onSubmit={submit} className="flex min-h-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription className="sr-only">{description}</DialogDescription>
            </DialogHeader>
            {body}
            <DialogFooter>{footer(DialogClose)}</DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <BottomSheetRoot open={open} onOpenChange={onOpenChange}>
      <BottomSheet
        scroll
        title={title}
        description={description}
        onOpenAutoFocus={openAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={onEscapeKeyDown}
      >
        <form noValidate onSubmit={submit} className="flex flex-col gap-4">
          {body}
          <div className="flex justify-end gap-2">{footer(SheetClose)}</div>
        </form>
      </BottomSheet>
    </BottomSheetRoot>
  )
}
