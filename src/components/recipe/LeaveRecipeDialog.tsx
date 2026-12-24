// Confirm taking a shared recipe off one's own list (#544; pattern: DeleteRecipeDialog). Opened from the detail header;
// `onCloseAutoFocus` lets the opener put focus back on its trigger.
import { useId, useRef, useState } from 'react'
import {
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
import { useUsers } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { useOffline } from '../../hooks/useOffline'
import { errorMessage } from '../../lib/errorMessage'
import type { GroupId, RecipeId, UserId } from '../../api/protocol'

export function LeaveRecipeDialog({
  open,
  onOpenChange: setOpen,
  recipeId,
  name,
  owner,
  sharedGroups,
  onLeft,
  onCloseAutoFocus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  recipeId: RecipeId
  name: string
  owner: UserId
  // The groups the recipe is shared with: whoever is in one keeps the access.
  sharedGroups: GroupId[]
  // `stillVisible`: through a group the user is in.
  onLeft: (stillVisible: boolean) => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  const ownerName = useUsers([owner])[0]?.name ?? 'Der Besitzer'
  const groups = useRequest(
    () => (open && sharedGroups.length > 0 ? foodly.listGroups() : Promise.resolve([])),
    [open, sharedGroups.length],
  )
  const groupsPending = sharedGroups.length > 0 && groups.status === 'loading'
  const via = groups.data?.find((g) => sharedGroups.includes(g.id))
  // Leaving needs the server; a dialog opened online stays, its confirm waits.
  const offline = useOffline()
  const offlineHintId = useId()

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the request running behind a closed dialog.
    if (pending) return
    // The dialog is opened from outside (no trigger here), so a stale error is cleared on the way out.
    if (!next) setError(null)
    setOpen(next)
  }

  const onConfirm = async () => {
    if (inFlight.current || offline || groupsPending) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      await foodly.leaveRecipe(recipeId, { keepCopy: via !== undefined })
      onLeft(via !== undefined)
    } catch (e) {
      setError(errorMessage(e, 'Entfernen fehlgeschlagen'))
      setPending(false)
      inFlight.current = false
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>‚{name}‘ aus deiner Liste entfernen?</AlertDialogTitle>
          <AlertDialogDescription>
            {via
              ? `Du siehst das Rezept weiter über die Gruppe ${via.name}, solange du in ihr bist.`
              : `Du verlierst den Zugriff. ${ownerName} müsste es dir erneut freigeben. Eigene Kopien bleiben erhalten.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {offline && (
          <p id={offlineHintId} className="text-sm text-muted-foreground">
            Entfernen ist offline nicht möglich.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: a failed request has to keep the dialog open for the error.
              aria-disabled instead of disabled keeps focus on the button while pending or offline. */}
          <Button
            variant="destructive"
            onClick={() => void onConfirm()}
            aria-disabled={pending || offline || groupsPending}
            aria-describedby={offline ? offlineHintId : undefined}
            className="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {pending && <Spinner className="size-4" />}
            Entfernen
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
