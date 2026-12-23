// Confirm „Erledigte entfernen“ (pattern: DeleteShoppingListDialog).
import { useEffect, useRef, useState } from 'react'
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

export function ClearCheckedDialog({
  open,
  onClose,
  list,
  ticksSaved,
  onCleared,
  onListGone,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  list: ShoppingList
  /** Waits for the ticks still being saved; false if one failed. */
  ticksSaved: () => Promise<boolean>
  onCleared: (list: ShoppingList) => void
  onListGone: () => void
  onCloseAutoFocus: (e: Event) => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  // Browser Back takes the dialog away even mid-request; a failure then needs a toast to be seen.
  const isOpen = useRef(open)
  useEffect(() => {
    isOpen.current = open
    return () => {
      isOpen.current = false
    }
  }, [open])
  const offline = useOffline()
  const count = list.items.filter((i) => i.checked).length

  const onConfirm = async () => {
    // Someone else may have cleared them while the dialog was open.
    if (inFlight.current || offline || count === 0) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      if (!(await ticksSaved())) {
        // The toast names the item; the list below shows its real state again, to check before trying once more.
        setError('Ein Haken wurde nicht gespeichert, deshalb wurde nichts entfernt.')
        return
      }
      onCleared(await foodly.shopping.clearChecked(list.id))
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) onListGone()
      else {
        const message = errorMessage(e, 'Entfernen fehlgeschlagen')
        if (!isOpen.current) toast.error(`Erledigte wurden nicht entfernt: ${message}`)
        setError(message)
      }
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    // Closing mid-request would leave the request running behind a closed dialog.
    <AlertDialog open={open} onOpenChange={(next) => !next && !pending && onClose()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Erledigte entfernen?</AlertDialogTitle>
          <AlertDialogDescription>
            {count === 0 ? (
              'Es ist nichts mehr abgehakt.'
            ) : (
              <>
                {count === 1 ? 'Der abgehakte Artikel wird' : `Alle ${count} abgehakten Artikel werden`} von der Liste
                gelöscht{list.groupId !== null && ', für alle in der Gruppe'}.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {offline && <p className="text-sm text-muted-foreground">Entfernen ist offline nicht möglich.</p>}
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending} className="touch:h-10">
            Abbrechen
          </AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: a failure has to keep the dialog open for the error. */}
          <Button
            variant="destructive"
            onClick={() => void onConfirm()}
            aria-disabled={pending || offline || count === 0}
            className="gap-1.5 touch:h-10 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {pending && <Spinner className="size-4" />}
            Entfernen
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
