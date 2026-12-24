// „Einladungen“ on the admin page (#603): every invite code, open ones first. New codes come out as ready links to the
// registration (`/register?code=…`, which takes the code from the URL); an unused code can be deleted, a used one
// can't (the backend answers 409).
import { useEffect, useId, useRef, useState } from 'react'
import { Plus, Ticket, Trash2 } from 'lucide-react'
import { Card, Input, Textarea, cn } from '@postxl/ui-components'
import { foodly } from '../../api'
import { ApiError } from '../../api/http'
import type { AdminInvite, UserId } from '../../api/protocol'
import { useUser } from '../../catalog/CatalogProvider'
import { useFocusOnOpen } from '../../hooks/useFocusOnOpen'
import { useOffline } from '../../hooks/useOffline'
import { useRequest } from '../../hooks/useRequest'
import { appUrl } from '../../lib/shareLink'
import { errorMessage, userErrorText } from '../../lib/errorMessage'
import { GroupRowsSkeleton } from '../group/GroupRows'
import { ROW_DIVIDER } from '../rowDivider'
import { EmptyState, ErrorState } from '../StateCard'
import { TriggerButton } from '../TriggerButton'
import { AdminConfirmDialog } from './AdminConfirmDialog'
import { AdminField } from './AdminField'
import { AdminFormDialog } from './AdminFormDialog'
import { AdminRowMenu } from './AdminRowMenu'
import { CopyField } from './CopyField'
import { adminDate } from './format'
import { useReportAdminOnly } from './adminOnly'
import { useRowDialogs } from './useRowDialogs'

const COUNT_MAX = 20
const NOTE_MAX = 200

// Natively without VITE_APP_URL there is no address to give out (shareLink.ts); then the code alone.
export function inviteLink(code: string): string {
  const base = appUrl()
  return base === null ? code : `${base}/register?code=${encodeURIComponent(code)}`
}

// Open codes first, each part oldest first (the backend's order).
const openFirst = (invites: AdminInvite[]) => [
  ...invites.filter((i) => i.usedAt === null),
  ...invites.filter((i) => i.usedAt !== null),
]

type Kind = 'delete'

export function AdminInvites() {
  const onAdminOnly = useReportAdminOnly()
  const offline = useOffline()
  const offlineHintId = useId()
  const { status, data, error, reload } = useRequest(
    () =>
      foodly.admin.listInvites().catch((e: unknown) => {
        onAdminOnly(e)
        throw e
      }),
    [],
  )
  // Created and deleted codes, applied to the loaded list without a refetch.
  const [local, setLocal] = useState<{ base: AdminInvite[]; list: AdminInvite[] } | null>(null)
  const invites = openFirst(local && local.base === data ? local.list : (data ?? []))
  const update = (change: (list: AdminInvite[]) => AdminInvite[]) => {
    if (data) setLocal({ base: data, list: change(local && local.base === data ? local.list : data) })
  }
  const dialogs = useRowDialogs<Kind, AdminInvite, string>((i) => i.code)
  // After a delete the row is gone; focus goes to „Einladung erstellen“ then.
  const createButton = dialogs.fallback
  const [create, setCreate] = useState<{ open: boolean; key: number } | null>(null)
  const { dialog } = dialogs

  return (
    <div className="flex flex-col gap-3" aria-busy={status === 'loading'}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Offene Codes stehen oben.</p>
        {/* aria-disabled offline, not disabled: focus falls back to this button when a dialog closes. */}
        <TriggerButton
          ref={createButton}
          variant="outline"
          size="sm"
          className="gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          aria-disabled={offline || undefined}
          aria-describedby={offline ? offlineHintId : undefined}
          onClick={() => {
            if (!offline) setCreate((c) => ({ open: true, key: (c?.key ?? 0) + 1 }))
          }}
        >
          <Plus aria-hidden className="size-4" />
          Einladung erstellen
        </TriggerButton>
      </div>
      {offline && (
        <p id={offlineHintId} className="text-sm text-muted-foreground">
          Ändern ist offline nicht möglich.
        </p>
      )}

      {status === 'loading' && <GroupRowsSkeleton rows={3} testId="admin-list-skeleton" />}
      {status === 'error' && (
        <ErrorState
          title="Einladungen konnten nicht geladen werden"
          description={userErrorText(error)}
          onRetry={reload}
        />
      )}
      {status === 'ready' && invites.length === 0 && (
        <EmptyState icon={Ticket} title="Noch keine Einladungen" description="Erstelle eine, um jemanden einzuladen." />
      )}
      {status === 'ready' && invites.length > 0 && (
        <Card className="gap-0 p-1">
          <ul aria-label="Einladungen">
            {invites.map((invite) => (
              <li key={invite.code} className={cn(ROW_DIVIDER, 'flex items-center gap-1 pr-1')}>
                <div className="min-w-0 flex-1 px-3 py-2.5">
                  <p className="flex min-w-0 items-center gap-2">
                    <code className="font-mono font-medium">{invite.code}</code>
                    {invite.note && <span className="truncate text-sm text-muted-foreground">{invite.note}</span>}
                  </p>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    erstellt am {adminDate(invite.createdAt)}
                    {invite.usedAt !== null && (
                      <>
                        {' · '}
                        <UsedBy invite={invite} />
                      </>
                    )}
                  </p>
                </div>
                {invite.usedAt === null && (
                  <AdminRowMenu
                    label={invite.code}
                    disabled={offline}
                    disabledHintId={offlineHintId}
                    triggerRef={dialogs.triggerRef(invite.code)}
                    items={[
                      {
                        label: 'Löschen',
                        icon: Trash2,
                        destructive: true,
                        onSelect: () => dialogs.open('delete', invite),
                      },
                    ]}
                  />
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {create && (
        <CreateInvitesDialog
          key={create.key}
          open={create.open}
          onClose={() => setCreate((c) => (c ? { ...c, open: false } : c))}
          onCreated={(created) => update((list) => [...list, ...created])}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            createButton.current?.focus()
          }}
        />
      )}
      {dialog?.kind === 'delete' && (
        <AdminConfirmDialog
          key={dialog.key}
          open={dialog.open}
          onClose={dialogs.close}
          title={`Code ${dialog.target.code} löschen?`}
          description="Wer den Link schon hat, kann sich damit nicht mehr registrieren."
          confirmLabel="Löschen"
          destructive
          failedText="Löschen hat nicht geklappt."
          onConfirm={async () => {
            const gone = dialog.target.code
            await foodly.admin.deleteInvite(gone).catch((e: unknown) => {
              if (!(e instanceof ApiError && e.status === 409 && e.code === 'CONFLICT')) throw e
              // Used in the meantime: the reloaded list shows it as used, without „Löschen“.
              reload()
              throw new Error('Der Code wurde inzwischen benutzt und bleibt deshalb.')
            })
            update((list) => list.filter((i) => i.code !== gone))
            dialogs.close()
          }}
          onCloseAutoFocus={dialogs.restoreFocus}
        />
      )}
    </div>
  )
}

// „benutzt von Anna am 03.10.2026“; without a user (deleted since) only the date.
function UsedBy({ invite }: { invite: AdminInvite }) {
  const at = invite.usedAt ? ` am ${adminDate(invite.usedAt)}` : ''
  return invite.usedBy === null ? <>benutzt{at}</> : <UsedByName id={invite.usedBy} at={at} />
}

function UsedByName({ id, at }: { id: UserId; at: string }) {
  const user = useUser(id)
  return <>{user ? `benutzt von ${user.name}${at}` : `benutzt${at}`}</>
}

function CreateInvitesDialog({
  open,
  onClose,
  onCreated,
  onCloseAutoFocus,
}: {
  open: boolean
  onClose: () => void
  onCreated: (invites: AdminInvite[]) => void
  onCloseAutoFocus: (e: Event) => void
}) {
  const countId = useId()
  const countErrorId = useId()
  const noteId = useId()
  const noteErrorId = useId()
  const countRef = useRef<HTMLInputElement>(null)
  const onOpenAutoFocus = useFocusOnOpen(countRef)
  const [count, setCount] = useState('1')
  const [note, setNote] = useState('')
  const [countError, setCountError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [created, setCreated] = useState<AdminInvite[] | null>(null)
  const inFlight = useRef(false)
  // The focused „Erstellen“ goes away with the form; the first „Kopieren“ takes the focus.
  const linksRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (created) linksRef.current?.querySelector('button')?.focus()
  }, [created])
  const reportAdminOnly = useReportAdminOnly()

  const submit = async () => {
    if (inFlight.current) return
    const n = Number(count)
    if (!Number.isInteger(n) || n < 1 || n > COUNT_MAX) {
      setCountError(`Zwischen 1 und ${COUNT_MAX}.`)
      countRef.current?.focus()
      return
    }
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const trimmed = note.trim()
      const invites = await foodly.admin.createInvites({ count: n, ...(trimmed && { note: trimmed }) })
      onCreated(invites)
      setCreated(invites)
    } catch (e) {
      reportAdminOnly(e)
      setError(errorMessage(e, 'Erstellen hat nicht geklappt. Bitte versuch es noch einmal.'))
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  if (created) {
    return (
      <AdminFormDialog
        open={open}
        onClose={onClose}
        title={created.length === 1 ? 'Einladung erstellt' : `${created.length} Einladungen erstellt`}
        description="Die neuen Einladungslinks"
        submitLabel={null}
        pending={false}
        error={null}
        onSubmit={() => {}}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <p className="text-sm text-muted-foreground">Jeder Link gilt für eine Registrierung.</p>
        <ul ref={linksRef} aria-label="Einladungslinks" className="flex flex-col gap-2">
          {created.map((invite) => (
            <li key={invite.code}>
              <CopyField value={inviteLink(invite.code)} label={`Link ${invite.code}`} />
            </li>
          ))}
        </ul>
      </AdminFormDialog>
    )
  }

  return (
    <AdminFormDialog
      open={open}
      onClose={onClose}
      title="Einladung erstellen"
      description="Anzahl und Notiz der neuen Einladungscodes"
      submitLabel="Erstellen"
      pending={pending}
      error={error}
      onSubmit={() => void submit()}
      onOpenAutoFocus={onOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <AdminField id={countId} label={`Anzahl (1–${COUNT_MAX})`} error={countError} errorId={countErrorId}>
        <Input
          ref={countRef}
          id={countId}
          type="number"
          inputMode="numeric"
          min={1}
          max={COUNT_MAX}
          value={count}
          onChange={(e) => {
            setCount(e.target.value)
            setCountError(null)
          }}
          disabled={pending}
          aria-invalid={countError !== null || undefined}
          aria-describedby={countError ? countErrorId : undefined}
        />
      </AdminField>
      <AdminField id={noteId} label="Notiz (optional)" error={null} errorId={noteErrorId}>
        <Textarea
          id={noteId}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={NOTE_MAX}
          rows={2}
          placeholder="z. B. Familie"
          disabled={pending}
        />
      </AdminField>
    </AdminFormDialog>
  )
}
