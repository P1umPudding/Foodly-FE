// „Löschen“ in „Eintrag bearbeiten“ (#668) with the confirmation of DeleteCategoryDialog: „Eintrag löschen?“. A 404
// means the entry is already gone, which the caller reports like a 404 on save.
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
  AlertDialogTrigger,
  Button,
  cn,
  Spinner,
} from '@postxl/ui-components'
import { ApiError, foodly } from '../../api'
import type { MealPlanEntry } from '../../api/protocol'
import { useOffline } from '../../hooks/useOffline'
import { errorMessage } from '../../lib/errorMessage'
import { TriggerButton } from '../TriggerButton'

export function DeleteEntryButton({
  entry,
  disabled,
  onDeleted,
  onGone,
  className,
}: {
  entry: MealPlanEntry
  disabled: boolean
  onDeleted: () => void
  onGone: () => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  const offline = useOffline()
  const offlineHintId = useId()

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the delete running behind a closed dialog.
    if (pending) return
    setOpen(next)
    if (!next) setError(null)
  }

  const onConfirm = async () => {
    if (inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      await foodly.mealPlan.remove(entry.id)
      onDeleted()
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) onGone()
      else setError(errorMessage(e, 'Löschen fehlgeschlagen'))
    } finally {
      setPending(false)
      inFlight.current = false
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogTrigger asChild>
        <TriggerButton variant="destructive" disabled={disabled} className={cn('touch:h-10', className)}>
          Löschen
        </TriggerButton>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Eintrag löschen?</AlertDialogTitle>
          <AlertDialogDescription>
            {entry.recipe ? 'Das Rezept selbst bleibt erhalten.' : 'Der Eintrag verschwindet aus dem Plan.'}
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
