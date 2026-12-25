// Confirm leaving someone else's category (#878; pattern: LeaveGroupDialog). Access through a group can't be left here, so
// the dialog then names the group and leads to it.
import { useId, useRef, useState } from 'react'
import { Link } from 'react-router'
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
import { ApiError, foodly } from '../../api'
import { useCurrentUserId, useUser } from '../../catalog/CatalogProvider'
import { useCategoryActions } from '../../catalog/useCategoryActions'
import { useOffline } from '../../hooks/useOffline'
import { useRequest } from '../../hooks/useRequest'
import { errorMessage } from '../../lib/errorMessage'
import type { Group, UserCategory, UserCategoryId, UserId } from '../../api/protocol'

type Ways = { direct: boolean; groups: Group[] }

async function loadWays(id: UserCategoryId, me: UserId | null): Promise<Ways> {
  const [members, mine] = await Promise.all([foodly.getCategoryMembers(id), foodly.listGroups()])
  return {
    direct: members.members.some((m) => m.userId === me),
    groups: mine.filter((g) => members.groups.some((s) => s.groupId === g.id)),
  }
}

const names = (groups: Group[]) => {
  const list = groups.map((g) => `‚${g.name}‘`)
  return list.length === 1
    ? `die Gruppe ${list[0]}`
    : `die Gruppen ${list.slice(0, -1).join(', ')} und ${list[list.length - 1]}`
}

function ownRecipes(n: number): string {
  if (n === 0) return ''
  return n === 1
    ? ' Dein Rezept verschwindet aus der Kategorie.'
    : ` Deine ${n} Rezepte verschwinden aus der Kategorie.`
}

export function LeaveCategoryDialog({
  open,
  onClose,
  category,
  onLeft,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  category: UserCategory
  // `stays`: the user is still in it, through a group.
  onLeft: (stays: boolean) => void
  onCloseAutoFocus?: (e: Event) => void
}) {
  const { leave } = useCategoryActions()
  const me = useCurrentUserId()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The server's word, for when the ways changed since they were loaded.
  const [refused, setRefused] = useState(false)
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)
  // Leaving needs the server; a dialog opened online stays, its confirm waits.
  const offline = useOffline()
  const offlineHintId = useId()
  const ways = useRequest(() => loadWays(category.id, me), [category.id, me])
  const owner = useUser(category.user)?.name ?? 'der Besitzer'
  // Unknown ways: nothing to confirm yet, the text would promise the wrong outcome.
  const known = ways.data !== null || refused
  const loading = ways.status === 'loading' && !refused
  const groups = ways.data?.groups ?? []
  const onlyThroughGroup = refused || (ways.data !== null && !ways.data.direct && groups.length > 0)
  const stays = groups.length > 0
  const ownGroup = groups.find((g) => g.owner === me)

  const onOpenChange = (next: boolean) => {
    // Closing mid-request would leave the request running behind a closed dialog.
    if (!next && !pending) onClose()
  }

  const onConfirm = async () => {
    if (inFlight.current || offline || !known) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      await leave(category.id, { stays })
      onLeft(stays)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ACCESS_VIA_GROUP') setRefused(true)
      else setError(errorMessage(e, 'Verlassen fehlgeschlagen'))
      setPending(false)
      inFlight.current = false
    }
  }

  const throughGroup = ownGroup
    ? // Nobody can leave a group of their own.
      `Du bist über deine eigene Gruppe ‚${ownGroup.name}‘ in dieser Kategorie. Nur ${owner} kann die Freigabe für die Gruppe beenden.`
    : `Du bist über ${groups.length > 0 ? names(groups) : 'eine Gruppe'} in dieser Kategorie. Um sie zu verlassen, musst du ${groups.length > 1 ? 'diese Gruppen' : 'die Gruppe'} verlassen.`
  const description = !known
    ? loading
      ? 'Zugriff wird geprüft …'
      : 'Dein Zugriff auf die Kategorie konnte nicht geprüft werden.'
    : onlyThroughGroup
      ? throughGroup
      : stays
        ? `Du bist auch über ${names(groups)} dabei und siehst die Kategorie weiter, solange du dort bist.`
        : `Du siehst sie danach nicht mehr, auch keine Rezepte, die du nur über sie siehst.${ownRecipes(category.myRecipes?.length ?? 0)}`

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus} aria-busy={loading}>
        <AlertDialogHeader>
          <AlertDialogTitle>„{category.name}“ verlassen?</AlertDialogTitle>
          <AlertDialogDescription aria-live="polite">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {offline && !onlyThroughGroup && (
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
          <AlertDialogCancel disabled={pending}>{onlyThroughGroup ? 'Schließen' : 'Abbrechen'}</AlertDialogCancel>
          {!known && !loading ? (
            <Button variant="outline" onClick={ways.reload} disabled={offline}>
              Erneut versuchen
            </Button>
          ) : onlyThroughGroup ? (
            <Button asChild variant="outline">
              <Link to={groups.length === 1 ? `/groups/${groups[0].id}` : '/groups'}>
                {groups.length === 1 ? 'Zur Gruppe' : 'Zu den Gruppen'}
              </Link>
            </Button>
          ) : (
            // A plain Button, not AlertDialogAction: a failed request has to keep the dialog open for the error.
            // aria-disabled instead of disabled keeps focus on the button while pending or offline.
            <Button
              variant="destructive"
              onClick={() => void onConfirm()}
              aria-disabled={pending || offline || !known}
              aria-describedby={offline ? offlineHintId : undefined}
              className="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50"
            >
              {(pending || loading) && <Spinner className="size-4" />}
              Verlassen
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
