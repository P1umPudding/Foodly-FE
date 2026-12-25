// One kind of link in the share dialog: a form to create one and the active ones, each to pass on or take back. All of it
// is saved at once, apart from the dialog's „Speichern“.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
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
import { Link2, QrCode, Trash2 } from 'lucide-react'
import { ApiError } from '../../api'
import type { ShareTarget, UserId } from '../../api/protocol'
import { useUserLookup } from '../../catalog/CatalogProvider'
import { useOffline } from '../../hooks/useOffline'
import { shareLink } from '../../lib/shareLink'
import { Skeleton } from '../Skeleton'
import { ErrorState } from '../StateCard'
import { expiryText } from './expiry'
import { QrCodeDialog } from './QrCodeDialog'
import { THIS_THING } from './target'
import type { Links } from './useLinks'

type AnyLink = { id: number; expiresAt: string | null; createdBy: UserId | null }

export type LinkTexts = {
  heading: string
  intro: string
  create: string
  created: string
  createFailed: string
  tooMany: string
  list: string
  remove: string
  removed: string
  removeFailed: string
  removeTitle: string
  removeText: string
}

const isDenied = (e: unknown) => e instanceof ApiError && (e.status === 403 || e.status === 404)

export function LinkSection<L extends AnyLink>({
  target,
  title,
  texts,
  links,
  create,
  remove,
  urlOf,
  detailsOf,
  notice,
  form,
  onPendingChange,
  locked,
}: {
  target: ShareTarget
  // Goes along when a link is shared.
  title: string
  texts: LinkTexts
  links: Links<L>
  // A string instead of a request: what is wrong with the choices.
  create: () => Promise<L> | string
  remove: (link: L) => Promise<void>
  urlOf: (link: L) => string | null
  // Shown before the expiry and before the creator.
  detailsOf?: (link: L) => { lead: string; sub: string }
  // Below the intro.
  notice?: ReactNode
  // The choices for a new link. A changed one calls `clearError`; `createLink` is for Enter in a text field.
  form: (parts: { button: ReactNode; pending: boolean; clearError: () => void; createLink: () => void }) => ReactNode
  // While a link is being created the dialog has to stay: closed, a failure would go unseen.
  onPendingChange: (pending: boolean) => void
  // The dialog is saving and closes afterwards: no new link that could fail behind its back.
  locked: boolean
}) {
  const offline = useOffline()
  const headingId = useId()
  const sectionRef = useRef<HTMLElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<L | null>(null)
  const noRight = `Du kannst für ${THIS_THING[target.kind]} keine Links mehr verwalten.`
  useEffect(() => {
    onPendingChange(pending)
    // The section can go while it creates a link (the right to share is gone); the dialog must close then.
    return () => onPendingChange(false)
  }, [pending, onPendingChange])
  // State lags a fast double click; the ref doesn't.
  const inFlight = useRef(false)

  const createLink = async () => {
    if (inFlight.current || offline || locked) return
    const request = create()
    if (typeof request === 'string') {
      setError(request)
      return
    }
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      links.add(await request)
      toast.success(texts.created)
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409 ? texts.tooMany : isDenied(e) ? noRight : texts.createFailed)
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  // Still known while the confirmation closes.
  const removingRef = useRef<number | null>(null)
  // Back to the row's button, or to the create button once the row is gone.
  const focusAfterRemove = (e: Event) => {
    e.preventDefault()
    const section = sectionRef.current
    const row = removingRef.current === null ? null : `[data-remove-link="${removingRef.current}"]`
    const next =
      (row && section?.querySelector<HTMLElement>(row)) || section?.querySelector<HTMLElement>('[data-create]')
    next?.focus()
  }

  const button = (
    // aria-disabled instead of disabled keeps the focus on the button.
    <Button
      type="button"
      variant="outline"
      data-create
      onClick={() => void createLink()}
      aria-disabled={pending || offline || locked || undefined}
      className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 touch:h-10"
    >
      {pending && <Spinner className="size-4" />}
      {texts.create}
    </Button>
  )

  return (
    <section ref={sectionRef} aria-labelledby={headingId} className="flex flex-col gap-3">
      <h3 id={headingId} className="sr-only">
        {texts.heading}
      </h3>
      <p className="text-sm text-muted-foreground">{texts.intro}</p>
      {notice}

      {form({ button, pending, clearError: () => setError(null), createLink: () => void createLink() })}

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {links.status === 'loading' && <Skeleton data-testid="links-skeleton" className="h-10 w-full" />}
      {links.status === 'error' && !offline && (
        <ErrorState compact title="Links konnten nicht geladen werden" onRetry={links.reload} />
      )}
      {links.list.length > 0 && (
        <ul aria-label={texts.list}>
          {links.list.map((link) => (
            <LinkRow
              key={link.id}
              link={link}
              details={detailsOf?.(link)}
              url={urlOf(link)}
              title={title}
              kind={texts.heading}
              offline={offline}
              removeLabel={texts.remove}
              onRemove={() => {
                removingRef.current = link.id
                setRemoving(link)
              }}
            />
          ))}
        </ul>
      )}

      {removing && (
        <RemoveLinkDialog
          texts={texts}
          noRight={noRight}
          remove={() => remove(removing)}
          onCancel={() => setRemoving(null)}
          onRemoved={() => {
            links.drop(removing.id)
            // „Zu viele Links“ is answered by this.
            setError(null)
            setRemoving(null)
          }}
          onCloseAutoFocus={focusAfterRemove}
        />
      )}
    </section>
  )
}

function LinkRow({
  link,
  details,
  url,
  title,
  kind,
  offline,
  removeLabel,
  onRemove,
}: {
  link: AnyLink
  details?: { lead: string; sub: string }
  url: string | null
  title: string
  // What the QR code's view calls a link without details.
  kind: string
  offline: boolean
  removeLabel: string
  onRemove: () => void
}) {
  // The buttons of several rows are told apart by what the row says.
  const textId = useId()
  const rowRef = useRef<HTMLLIElement>(null)
  const [qrOpen, setQrOpen] = useState(false)
  return (
    <li ref={rowRef} className="border-t border-divider first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-1 py-2">
        <div id={textId} className="min-w-40 flex-1 text-sm">
          <p>
            {details && `${details.lead} · `}
            {expiryText(link.expiresAt)}
          </p>
          <p className="text-xs wrap-anywhere text-muted-foreground">
            {details && `${details.sub} · `}
            {link.createdBy === null ? 'erstellt von einem gelöschten Konto' : <Creator id={link.createdBy} />}
          </p>
        </div>
        <div className="-mr-2.5 ml-auto flex flex-wrap justify-end">
          {url !== null && (
            <>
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
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-describedby={textId}
                aria-haspopup="dialog"
                data-qr-code
                onClick={() => setQrOpen(true)}
                className="gap-1.5 touch:h-10"
              >
                <QrCode aria-hidden className="size-4" />
                QR-Code
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-describedby={textId}
            aria-disabled={offline || undefined}
            data-remove-link={link.id}
            onClick={() => !offline && onRemove()}
            className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 touch:h-10"
          >
            <Trash2 aria-hidden className="size-4" />
            {removeLabel}
          </Button>
        </div>
      </div>
      {url !== null && (
        <QrCodeDialog
          open={qrOpen}
          onClose={() => setQrOpen(false)}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            // Looked up, not a ref: postxl's Button doesn't forward refs.
            rowRef.current?.querySelector<HTMLElement>('[data-qr-code]')?.focus()
          }}
          url={url}
          title={title}
          text={`${details?.lead ?? kind}, ${expiryText(link.expiresAt)}`}
        />
      )}
    </li>
  )
}

function Creator({ id }: { id: UserId }) {
  const { user, unknown } = useUserLookup(id)
  return <>erstellt von {user?.name ?? (unknown ? 'Unbekannte Person' : '…')}</>
}

function RemoveLinkDialog({
  texts,
  noRight,
  remove,
  onCancel,
  onRemoved,
  onCloseAutoFocus,
}: {
  texts: LinkTexts
  noRight: string
  remove: () => Promise<void>
  onCancel: () => void
  onRemoved: () => void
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
      await remove()
      toast.success(texts.removed)
      onRemoved()
    } catch (e) {
      inFlight.current = false
      setPending(false)
      setError(isDenied(e) ? noRight : texts.removeFailed)
    }
  }

  return (
    <AlertDialog open onOpenChange={(next) => !next && !pending && onCancel()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{texts.removeTitle}</AlertDialogTitle>
          <AlertDialogDescription>{texts.removeText}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          {/* A plain Button, not AlertDialogAction: a failed request keeps the dialog open for the error. */}
          <Button
            type="button"
            variant="destructive"
            onClick={() => void confirm()}
            aria-disabled={pending || offline || undefined}
            className="gap-1.5 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {pending && <Spinner className="size-4" />}
            {texts.remove}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
