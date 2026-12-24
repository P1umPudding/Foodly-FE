// „Öffentlicher Link“ in the share dialog (#516), for owner and editors: create a link anyone can read the recipe with,
// pass it on, take it back. Saved at once, apart from the dialog's „Speichern“.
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
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  toast,
} from '@postxl/ui-components'
import { Link2, Trash2 } from 'lucide-react'
import { ApiError, foodly } from '../../api'
import type { PublicLink, RecipeId, UserId } from '../../api/protocol'
import { useUserLookup } from '../../catalog/CatalogProvider'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { useRequest } from '../../hooks/useRequest'
import { publicLink, shareLink } from '../../lib/shareLink'
import { addDays } from '../../planner/dates'
import { DayField } from '../planner/DayField'
import { Skeleton } from '../Skeleton'
import { ErrorState } from '../StateCard'

type Expiry = 'never' | '1' | '7' | '30' | 'date'
const EXPIRY_LABEL: Record<Expiry, string> = {
  '1': '1 Tag',
  '7': '7 Tage',
  '30': '30 Tage',
  never: 'Nie',
  date: 'Eigenes Datum',
}
const EXPIRY_ORDER: Expiry[] = ['1', '7', '30', 'date', 'never']
const DAY_MS = 24 * 60 * 60 * 1000

const CREATE_FAILED = 'Der Link konnte nicht erzeugt werden. Bitte versuch es noch einmal.'
const TOO_MANY = 'Mehr als 20 aktive Links gehen nicht. Lösche zuerst einen.'
const NOT_FUTURE = 'Das Datum muss in der Zukunft liegen.'
const NO_RIGHT = 'Du kannst für dieses Rezept keine Links mehr verwalten.'
const DELETE_FAILED = 'Löschen hat nicht geklappt. Bitte versuch es noch einmal.'

const dayFormat = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
const formatDay = (d: Date) => dayFormat.format(d)

// An own date lasts until that day ends where the user is.
function expiresAt(expiry: Expiry, day: Date): Date | null {
  if (expiry === 'never') return null
  if (expiry === 'date') return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59)
  return new Date(Date.now() + Number(expiry) * DAY_MS)
}

const isDenied = (e: unknown) => e instanceof ApiError && (e.status === 403 || e.status === 404)

export function PublicLinks({
  recipeId,
  title,
  onPendingChange,
}: {
  recipeId: RecipeId
  title: string
  // While a link is being created the dialog has to stay: closed, a failure would go unseen.
  onPendingChange: (pending: boolean) => void
}) {
  const isDesktop = useIsDesktop()
  const offline = useOffline()
  const headingId = useId()
  const selectId = useId()
  const sectionRef = useRef<HTMLElement>(null)
  const loaded = useRequest(() => foodly.listPublicLinks(recipeId), [recipeId])
  // Created or deleted here, on top of the loaded list.
  const [created, setCreated] = useState<PublicLink[]>([])
  const [deleted, setDeleted] = useState<number[]>([])
  const links = [...created, ...(loaded.data ?? []).filter((l) => !created.some((c) => c.id === l.id))].filter(
    (l) => !deleted.includes(l.id),
  )
  const [expiry, setExpiry] = useState<Expiry>('7')
  const [day, setDay] = useState(() => addDays(new Date(), 7))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<PublicLink | null>(null)
  useEffect(() => {
    onPendingChange(pending)
  }, [pending, onPendingChange])
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)

  const create = async () => {
    if (inFlight.current || offline) return
    const until = expiresAt(expiry, day)
    // The dialog may have stayed open past midnight.
    if (until !== null && until.getTime() <= Date.now()) {
      setError(NOT_FUTURE)
      return
    }
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const link = await foodly.createPublicLink(recipeId, until === null ? null : until.toISOString())
      setCreated((before) => [link, ...before])
      toast.success('Link erzeugt')
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409 ? TOO_MANY : isDenied(e) ? NO_RIGHT : CREATE_FAILED)
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  // Still known while the confirmation closes.
  const deletingRef = useRef<number | null>(null)
  // Back to the row's button, or to „Link erzeugen“ once the row is gone.
  const focusAfterDelete = (e: Event) => {
    e.preventDefault()
    const section = sectionRef.current
    const row = deletingRef.current === null ? null : `[data-delete-link="${deletingRef.current}"]`
    const target =
      (row && section?.querySelector<HTMLElement>(row)) || section?.querySelector<HTMLElement>('[data-create]')
    target?.focus()
  }
  const askDelete = (link: PublicLink) => {
    deletingRef.current = link.id
    setDeleting(link)
  }

  return (
    <section ref={sectionRef} aria-labelledby={headingId} className="flex flex-col gap-3 border-t pt-4">
      <div>
        <h3 id={headingId} className="text-sm font-semibold">
          Öffentlicher Link
        </h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Wer den Link hat, kann das Rezept ohne Konto ansehen, aber nicht ändern.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={selectId}>Ablauf</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={expiry}
            onValueChange={(v) => {
              setExpiry(v as Expiry)
              setError(null)
            }}
            disabled={pending}
          >
            <SelectTrigger id={selectId} className="min-w-36 flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EXPIRY_ORDER.map((e) => (
                <SelectItem key={e} value={e}>
                  {EXPIRY_LABEL[e]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* aria-disabled instead of disabled keeps the focus on the button. */}
          <Button
            type="button"
            variant="outline"
            data-create
            onClick={() => void create()}
            aria-disabled={pending || offline || undefined}
            className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 touch:h-10"
          >
            {pending && <Spinner className="size-4" />}
            Link erzeugen
          </Button>
        </div>
        {expiry === 'date' && (
          <div className="flex flex-col gap-1">
            <DayField
              date={day}
              onChange={(d) => {
                setDay(d)
                setError(null)
              }}
              inline={!isDesktop}
              min={addDays(new Date(), 0)}
              format={formatDay}
            />
            <p className="text-xs text-muted-foreground">Gilt bis zum Ende dieses Tages.</p>
          </div>
        )}
      </div>

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loaded.status === 'loading' && <Skeleton data-testid="links-skeleton" className="h-10 w-full" />}
      {loaded.status === 'error' && !offline && (
        <ErrorState compact title="Links konnten nicht geladen werden" onRetry={loaded.reload} />
      )}
      {links.length > 0 && (
        <ul aria-label="Aktive Links">
          {links.map((link) => (
            <LinkRow key={link.id} link={link} title={title} offline={offline} onDelete={() => askDelete(link)} />
          ))}
        </ul>
      )}

      {deleting && (
        <DeleteLinkDialog
          recipeId={recipeId}
          link={deleting}
          onCancel={() => setDeleting(null)}
          onDeleted={() => {
            setDeleted((before) => [...before, deleting.id])
            // „Zu viele Links“ is answered by this.
            setError(null)
            setDeleting(null)
          }}
          onCloseAutoFocus={focusAfterDelete}
        />
      )}
    </section>
  )
}

const expiryText = (link: PublicLink) =>
  link.expiresAt === null ? 'läuft nicht ab' : `läuft ab am ${formatDay(new Date(link.expiresAt))}`

function LinkRow({
  link,
  title,
  offline,
  onDelete,
}: {
  link: PublicLink
  title: string
  offline: boolean
  onDelete: () => void
}) {
  const url = publicLink(link.token)
  // The buttons of several rows are told apart by what the row says.
  const textId = useId()
  return (
    <li className="border-t border-divider first:border-t-0">
      <div className="flex items-center gap-1 py-2">
        <div id={textId} className="min-w-0 flex-1 text-sm">
          <p>{expiryText(link)}</p>
          <p className="text-xs wrap-anywhere text-muted-foreground">
            {link.createdBy === null ? 'erstellt von einem gelöschten Konto' : <Creator id={link.createdBy} />}
          </p>
        </div>
        {url !== null && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-describedby={textId}
            onClick={() => void shareLink({ url, title })}
            className="gap-1.5 touch:h-10"
          >
            <Link2 aria-hidden className="size-4" />
            Link teilen
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-describedby={textId}
          aria-disabled={offline || undefined}
          data-delete-link={link.id}
          onClick={() => !offline && onDelete()}
          className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 touch:h-10"
        >
          <Trash2 aria-hidden className="size-4" />
          Löschen
        </Button>
      </div>
    </li>
  )
}

function Creator({ id }: { id: UserId }) {
  const { user, unknown } = useUserLookup(id)
  return <>erstellt von {user?.name ?? (unknown ? 'Unbekannte Person' : '…')}</>
}

function DeleteLinkDialog({
  recipeId,
  link,
  onCancel,
  onDeleted,
  onCloseAutoFocus,
}: {
  recipeId: RecipeId
  link: PublicLink
  onCancel: () => void
  onDeleted: () => void
  onCloseAutoFocus: (e: Event) => void
}) {
  const offline = useOffline()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)

  const confirm = async () => {
    if (inFlight.current || offline) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      await foodly.deletePublicLink(recipeId, link.id)
      toast.success('Link gelöscht')
      onDeleted()
    } catch (e) {
      inFlight.current = false
      setPending(false)
      setError(isDenied(e) ? NO_RIGHT : DELETE_FAILED)
    }
  }

  return (
    <AlertDialog open onOpenChange={(next) => !next && !pending && onCancel()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Link löschen?</AlertDialogTitle>
          <AlertDialogDescription>
            Wer diesen Link hat, kann das Rezept damit nicht mehr ansehen. Das lässt sich nicht rückgängig machen.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: a failed delete keeps the dialog open for the error. */}
          <Button
            type="button"
            variant="destructive"
            onClick={() => void confirm()}
            aria-disabled={pending || offline || undefined}
            className="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {pending && <Spinner className="size-4" />}
            Löschen
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
