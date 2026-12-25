// Confirm taking a shared recipe off one's own list (#544; pattern: DeleteRecipeDialog). Opened from the detail header;
// Access through a shared category can't be ended here, so the dialog then explains it and leads to the category (#880).
// `onCloseAutoFocus` lets the opener put focus back on its trigger.
import { useId, useRef, useState } from 'react'
import { Link } from 'react-router'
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
import { ApiError, foodly } from '../../api'
import { isOwnCategory } from '../../api/views'
import { useRefreshCategories, useUsers } from '../../catalog/CatalogProvider'
import { useRequest } from '../../hooks/useRequest'
import { useOffline } from '../../hooks/useOffline'
import { errorMessage } from '../../lib/errorMessage'
import { joinAnd } from '../../lib/joinAnd'
import { categoryPageHref } from '../shell/nav'
import type { GroupId, RecipeId, UserCategory, UserId } from '../../api/protocol'

const CHECKING = 'Zugriff wird geprüft …'

export function LeaveRecipeDialog({
  open,
  onOpenChange: setOpen,
  recipeId,
  name,
  owner,
  direct,
  viaCategories,
  categoriesStatus,
  sharedGroups,
  onLeft,
  onCloseAutoFocus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  recipeId: RecipeId
  name: string
  owner: UserId
  // On the recipe's own lists; otherwise there is nothing to take off here.
  direct: boolean
  // Those that let the user see the recipe, whatever happens to the direct share.
  viaCategories: UserCategory[]
  categoriesStatus: 'loading' | 'ready' | 'error'
  // The groups the recipe is shared with: whoever is in one keeps the access.
  sharedGroups: GroupId[]
  // `stillVia`: what the user still sees the recipe through, as text; null, the access is gone.
  onLeft: (stillVia: string | null) => void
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
  const waysPending = categoriesStatus === 'loading' || (sharedGroups.length > 0 && groups.status === 'loading')
  const via = groups.data?.find((g) => sharedGroups.includes(g.id))
  // The server's word, for when the direct share or the categories changed since they were loaded.
  const [refused, setRefused] = useState(false)
  const refreshCategories = useRefreshCategories()
  const viaOnly = !direct || refused
  const ways = [
    ...(via ? [`die Gruppe ${via.name}`] : []),
    ...viaCategories.map((c) => `${isOwnCategory(c) ? 'deine' : 'die'} Kategorie „${c.name}“`),
  ]
  const stillVia = ways.length > 0 ? joinAnd(ways) : null
  const onlyCategory = viaCategories.length === 1 ? viaCategories[0] : null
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
    if (inFlight.current || offline || waysPending) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      await foodly.leaveRecipe(recipeId, { keepCopy: stillVia !== null })
      // Through a category it can be opened again, now to explain that.
      if (stillVia !== null) {
        setPending(false)
        inFlight.current = false
      }
      onLeft(stillVia)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ACCESS_VIA_CATEGORY') {
        setRefused(true)
        refreshCategories()
      } else setError(errorMessage(e, 'Entfernen fehlgeschlagen'))
      setPending(false)
      inFlight.current = false
    }
  }

  const explanation = () => {
    if (waysPending) return CHECKING
    if (ways.length === 0)
      return 'Du siehst das Rezept nur über eine Kategorie. Um es zu entfernen, musst du sie verlassen.'
    if (ways.length > 1)
      return `Du siehst das Rezept über ${joinAnd(ways)}. Es verschwindet erst aus deiner Liste, wenn du es über keinen dieser Wege mehr siehst.`
    return onlyCategory && isOwnCategory(onlyCategory)
      ? `Du siehst das Rezept nur über ${ways[0]}. Um es zu entfernen, nimm es aus der Kategorie.`
      : `Du siehst das Rezept nur über ${ways[0]}. Um es zu entfernen, musst du die Kategorie verlassen.`
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>‚{name}‘ aus deiner Liste entfernen?</AlertDialogTitle>
          <AlertDialogDescription>
            {viaOnly
              ? explanation()
              : waysPending
                ? CHECKING
                : stillVia
                  ? `Du siehst das Rezept weiter über ${stillVia}${ways.length === 1 && !(onlyCategory && isOwnCategory(onlyCategory)) ? ', solange du in ihr bist' : ''}.`
                  : categoriesStatus === 'error'
                    ? 'Deine direkte Freigabe endet. Ob du das Rezept über eine Kategorie weiter siehst, ließ sich nicht prüfen.'
                    : `Du verlierst den Zugriff. ${ownerName} müsste es dir erneut freigeben. Eigene Kopien bleiben erhalten.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {offline && !viaOnly && (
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
          <AlertDialogCancel disabled={pending}>{viaOnly ? 'Schließen' : 'Abbrechen'}</AlertDialogCancel>
          {viaOnly && (
            <Button asChild variant="outline">
              <Link to={onlyCategory ? categoryPageHref(onlyCategory.id) : '/categories'}>
                {onlyCategory ? 'Zur Kategorie' : 'Zu den Kategorien'}
              </Link>
            </Button>
          )}
          {!viaOnly && (
            // A plain Button, not AlertDialogAction: a failed request has to keep the dialog open for the error. aria-disabled instead of disabled keeps focus on the button while pending or offline.
            <Button
              variant="destructive"
              onClick={() => void onConfirm()}
              aria-disabled={pending || offline || waysPending}
              aria-describedby={offline ? offlineHintId : undefined}
              className="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50"
            >
              {pending && <Spinner className="size-4" />}
              Entfernen
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
