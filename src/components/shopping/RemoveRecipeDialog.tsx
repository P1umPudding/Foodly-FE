// Confirm „Von der Liste entfernen“ for one recipe of the list (#888, pattern: ClearCheckedDialog).
import { useRef, useState } from 'react'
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
import type { RecipeId, ShoppingList } from '../../api/protocol'
import { useOffline } from '../../hooks/useOffline'
import { useStillOpen } from '../../hooks/useStillOpen'
import { errorMessage } from '../../lib/errorMessage'
import { unknownShares } from '../../shopping/items'

export function RemoveRecipeDialog({
  open,
  onClose,
  list,
  recipe,
  ticksSaved,
  onRemoved,
  onRecipeGone,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  list: ShoppingList
  /** `name` without tag tokens. */
  recipe: { id: RecipeId; name: string }
  /** Settles once every running tick is answered. */
  ticksSaved: () => Promise<unknown>
  onRemoved: (list: ShoppingList) => void
  /** Someone else took the recipe off, or the whole list is gone. Settles once the list is loaded again. */
  onRecipeGone: () => Promise<void>
  onCloseAutoFocus: (e: Event) => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  const stillOpen = useStillOpen(open)
  const offline = useOffline()
  const unknown = unknownShares(list.items, recipe.id)

  const onConfirm = async () => {
    // The dialog still takes clicks while it fades out.
    if (!open || inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      // A tick overtaken by this would find its item gone and report that. Whether it worked makes no difference here.
      await ticksSaved().catch(() => {})
      onRemoved(await foodly.shopping.removeRecipe(list.id, recipe.id))
      toast.success(`„${recipe.name}“ entfernt`)
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        await onRecipeGone()
        onClose()
      } else {
        const message = errorMessage(e, 'Entfernen fehlgeschlagen')
        if (!stillOpen.current) toast.error(`„${recipe.name}“ wurde nicht entfernt: ${message}`)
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
          <AlertDialogTitle className="wrap-anywhere">„{recipe.name}“ von der Liste entfernen?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="flex flex-col gap-2">
              <p>
                Zutaten nur für dieses Rezept verschwinden, bei gemeinsamen wird die Menge abgezogen. Das gilt auch für
                erledigte Artikel.
              </p>
              {unknown > 0 && (
                <p>
                  Bei {unknown} {unknown === 1 ? 'Artikel' : 'Artikeln'} ist die Menge für dieses Rezept nicht bekannt.
                  Sie bleibt unverändert.
                </p>
              )}
              {list.groupId !== null && <p>Gilt für alle Mitglieder der Gruppe.</p>}
            </div>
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
            aria-disabled={pending || offline}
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
