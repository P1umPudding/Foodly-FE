// Confirm leaving a group as a member (#544; pattern: DeleteGroupDialog). Opened from the group page's header button.
import { useId, useRef, useState } from 'react'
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
} from '@postxl/ui-components'
import { foodly } from '../../api'
import { useOffline } from '../../hooks/useOffline'
import { errorMessage } from '../../lib/errorMessage'
import type { Group } from '../../api/protocol'

export function LeaveGroupDialog({
  open,
  onClose,
  group,
  onLeft,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  group: Group
  onLeft: () => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  // Leaving needs the server; a dialog opened online stays, its confirm waits.
  const offline = useOffline()
  const offlineHintId = useId()

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the request running behind a closed dialog.
    if (!next && !pending) onClose()
  }

  const onConfirm = async () => {
    if (inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      await foodly.leaveGroup(group.id)
      onLeft()
    } catch (e) {
      setError(errorMessage(e, 'Verlassen fehlgeschlagen'))
      setPending(false)
      inFlight.current = false
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Gruppe ‚{group.name}‘ verlassen?</AlertDialogTitle>
          <AlertDialogDescription>
            Du siehst sie danach nicht mehr. Rezepte, die nur über die Gruppe mit dir geteilt sind, siehst du dann auch
            nicht mehr.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {offline && (
          <p id={offlineHintId} className="text-sm text-muted-foreground">
            Verlassen ist offline nicht möglich.
          </p>
        )}
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: a failed request has to keep the dialog open for the error.
              aria-disabled instead of disabled keeps focus on the button while pending or offline. */}
          <Button
            variant="destructive"
            onClick={() => void onConfirm()}
            aria-disabled={pending || offline}
            aria-describedby={offline ? offlineHintId : undefined}
            className="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {pending && <Spinner className="size-4" />}
            Verlassen
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
