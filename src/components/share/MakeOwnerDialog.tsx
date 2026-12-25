// „Zum Besitzer machen“ (#553) for a recipe or a category (#879), saved at once after this confirmation.
import { useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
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
  toast,
} from '@postxl/ui-components'
import type { UserId } from '../../api/protocol'
import { useUserLookup } from '../../catalog/CatalogProvider'
import { useOffline } from '../../hooks/useOffline'
import { isDenied, SHARE_OFFLINE_HINT } from './shareErrors'

const TRANSFER_FAILED = 'Das hat nicht geklappt. Bitte versuch es noch einmal.'

export function MakeOwnerDialog<T>({
  name: thing,
  transfer,
  userId,
  unsaved,
  warning,
  onCancel,
  onGone,
  onDone,
  onCloseAutoFocus,
}: {
  // Of the recipe or category.
  name: string
  transfer: (to: UserId) => Promise<T>
  userId: UserId
  unsaved: boolean
  // What else the handover brings with it.
  warning?: string | false
  onCancel: () => void
  // 403/404: no longer mine or no longer there; the share dialog takes over with its „Schließen“.
  onGone: () => void
  onDone: (transferred: T) => void
  onCloseAutoFocus: (e: Event) => void
}) {
  const offline = useOffline()
  const name = useUserLookup(userId).user?.name ?? 'Unbekannte Person'
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)

  const confirm = async () => {
    if (inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const updated = await transfer(userId)
      toast.success(`${name} ist jetzt Besitzer`)
      onDone(updated)
    } catch (err) {
      inFlight.current = false
      setPending(false)
      if (isDenied(err)) onGone()
      else setError(TRANSFER_FAILED)
    }
  }

  return (
    <AlertDialog open onOpenChange={(next) => !next && !pending && onCancel()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Zum Besitzer machen?</AlertDialogTitle>
          <AlertDialogDescription>
            <strong>{name}</strong> wird Besitzer von ‚{thing}‘. Du bleibst Bearbeiter. Rückgängig machen kann das
            danach nur {name}.{unsaved && ' Nicht gespeicherte Änderungen gehen verloren.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {warning && <p className="text-sm">{warning}</p>}
        {offline && <p className="text-sm text-muted-foreground">{SHARE_OFFLINE_HINT}</p>}
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: that one closes the dialog before the request has answered.
              aria-disabled keeps the focus inside while it runs, as in DeleteRecipeDialog. */}
          <Button
            onClick={() => void confirm()}
            aria-disabled={pending || offline || undefined}
            className="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
            Zum Besitzer machen
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
