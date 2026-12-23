// Confirm deleting a shopping list (pattern: DeleteGroupDialog).
import { useEffect, useId, useRef, useState } from 'react'
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Spinner,
  toast,
} from '@postxl/ui-components'
import { ApiError, foodly } from '../../api'
import type { ShoppingList } from '../../api/protocol'
import { useOffline } from '../../hooks/useOffline'
import { errorMessage } from '../../lib/errorMessage'

export function DeleteShoppingListDialog({
  open,
  onClose,
  list,
  onDeleted,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  list: Pick<ShoppingList, 'id' | 'name' | 'groupId'>
  onDeleted: () => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  // Browser Back closes the dialog even mid-request (Shopping); a failure then needs a toast to be seen.
  const isOpen = useRef(open)
  useEffect(() => {
    isOpen.current = open
  }, [open])
  const offline = useOffline()
  const offlineHintId = useId()

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the delete running behind a closed dialog.
    if (!next && !pending) onClose()
  }

  const onConfirm = async () => {
    if (inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      await foodly.shopping.remove(list.id).catch((e: unknown) => {
        // Someone else deleted it first: gone is what was asked for.
        if (!(e instanceof ApiError && e.status === 404)) throw e
      })
      onDeleted()
    } catch (e) {
      const message = errorMessage(e, 'Löschen fehlgeschlagen')
      if (!isOpen.current) toast.error(`„${list.name}“ wurde nicht gelöscht: ${message}`)
      setError(message)
      setPending(false)
      inFlight.current = false
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Liste löschen?</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            „{list.name}“ wird mit allen Artikeln gelöscht{list.groupId !== null && ', für alle in der Gruppe'}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {offline && (
          <p id={offlineHintId} className="text-sm text-muted-foreground">
            Löschen ist offline nicht möglich.
          </p>
        )}
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending} className="touch:h-10">
            Abbrechen
          </AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: a failed delete has to keep the dialog open for the error.
              aria-disabled instead of disabled keeps focus on the button while pending or offline. */}
          <Button
            variant="destructive"
            onClick={() => void onConfirm()}
            aria-disabled={pending || offline}
            aria-describedby={offline ? offlineHintId : undefined}
            className="gap-1.5 touch:h-10 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {pending && <Spinner className="size-4" />}
            Löschen
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
