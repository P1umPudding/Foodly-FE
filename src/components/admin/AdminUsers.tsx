// „Personen“ on the admin page (#603): every account, searchable by name and email, with edit, password reset and
// disabling from the row's ⋯. The own account can't be disabled (the backend answers 422 too).
import { useId, useRef, useState } from 'react'
import { Ban, KeyRound, Pencil, UserCheck, Users } from 'lucide-react'
import { Input, cn } from '@postxl/ui-components'
import { foodly } from '../../api'
import { ApiError } from '../../api/http'
import type { AdminUser, UserId } from '../../api/protocol'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { useFocusOnOpen } from '../../hooks/useFocusOnOpen'
import { useOffline } from '../../hooks/useOffline'
import { usePagedList } from '../../hooks/usePagedList'
import { errorMessage } from '../../lib/errorMessage'
import { ROW_DIVIDER } from '../rowDivider'
import { AdminConfirmDialog } from './AdminConfirmDialog'
import { AdminField as Field } from './AdminField'
import { AdminFormDialog } from './AdminFormDialog'
import { AdminList, useAdminSearch } from './AdminList'
import { AdminRowMenu } from './AdminRowMenu'
import { CopyField } from './CopyField'
import { adminDate, countText } from './format'
import { useReportAdminOnly } from './adminOnly'
import { useRowDialogs } from './useRowDialogs'

const NAME_MAX = 60
const EMAIL_MAX = 254
// The backend's shape check (`local@domain.tld`); it trims first.
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type Kind = 'edit' | 'reset' | 'password' | 'disable' | 'enable'

export function AdminUsers() {
  const onAdminOnly = useReportAdminOnly()
  const me = useCurrentUserId()
  const offline = useOffline()
  const offlineHintId = useId()
  const search = useAdminSearch()
  const list = usePagedList(
    (page) =>
      foodly.admin.listUsers(search.q, page).catch((e: unknown) => {
        onAdminOnly(e)
        throw e
      }),
    search.q,
    (u) => u.id,
  )
  const dialogs = useRowDialogs<Kind, AdminUser, UserId>((u) => u.id)
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null)
  const replace = (saved: AdminUser) => list.update((items) => items.map((u) => (u.id === saved.id ? saved : u)))
  const { dialog } = dialogs

  return (
    <>
      {offline && (
        <p id={offlineHintId} className="mb-3 text-sm text-muted-foreground">
          Ändern ist offline nicht möglich.
        </p>
      )}
      <AdminList
        list={list}
        search={search}
        searchLabel="Name oder E-Mail suchen"
        label="Personen"
        noun="Personen"
        emptyIcon={Users}
      >
        {(user) => (
          <li key={user.id} className={cn(ROW_DIVIDER, 'flex items-center gap-1 pr-1')}>
            <div className="min-w-0 flex-1 px-3 py-2.5">
              <p className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium">{user.name}</span>
                {user.isAdmin && <Tag>Admin</Tag>}
                {user.disabledAt && <Tag destructive>gesperrt</Tag>}
              </p>
              <p className="truncate text-sm text-muted-foreground">{user.email}</p>
              <p className="text-sm text-muted-foreground tabular-nums">
                seit {adminDate(user.createdAt)} · {countText(user.recipeCount, 'Rezept', 'Rezepte')} ·{' '}
                {countText(user.groupCount, 'Gruppe', 'Gruppen')}
              </p>
            </div>
            <AdminRowMenu
              label={user.name}
              disabled={offline}
              disabledHintId={offlineHintId}
              triggerRef={dialogs.triggerRef(user.id)}
              items={[
                { label: 'Bearbeiten', icon: Pencil, onSelect: () => dialogs.open('edit', user) },
                { label: 'Passwort zurücksetzen', icon: KeyRound, onSelect: () => dialogs.open('reset', user) },
                ...(user.id === me
                  ? []
                  : user.disabledAt
                    ? [{ label: 'Entsperren', icon: UserCheck, onSelect: () => dialogs.open('enable', user) }]
                    : [
                        {
                          label: 'Sperren',
                          icon: Ban,
                          destructive: true,
                          onSelect: () => dialogs.open('disable', user),
                        },
                      ]),
              ]}
            />
          </li>
        )}
      </AdminList>

      {dialog?.kind === 'edit' && (
        <EditUserDialog
          key={dialog.key}
          open={dialog.open}
          user={dialog.target}
          onClose={dialogs.close}
          onSaved={replace}
          onCloseAutoFocus={dialogs.restoreFocus}
        />
      )}
      {dialog?.kind === 'reset' && (
        <AdminConfirmDialog
          key={dialog.key}
          open={dialog.open}
          onClose={dialogs.close}
          title="Passwort zurücksetzen?"
          description={`${dialog.target.name} bekommt ein neues, zufälliges Passwort und wird überall abgemeldet.`}
          confirmLabel="Zurücksetzen"
          failedText="Zurücksetzen hat nicht geklappt."
          onConfirm={async () => {
            const { temporaryPassword: password } = await foodly.admin.resetPassword(dialog.target.id)
            setTemporaryPassword(password)
            dialogs.switchTo('password')
          }}
          onCloseAutoFocus={dialogs.restoreFocus}
        />
      )}
      {dialog?.kind === 'password' && temporaryPassword !== null && (
        <AdminFormDialog
          key={dialog.key}
          open={dialog.open}
          onClose={() => {
            dialogs.close()
            setTemporaryPassword(null)
          }}
          title="Neues Passwort"
          description={`Temporäres Passwort für ${dialog.target.name}`}
          submitLabel={null}
          pending={false}
          error={null}
          onSubmit={() => {}}
          onCloseAutoFocus={dialogs.restoreFocus}
        >
          <p className="text-sm">
            Das temporäre Passwort für <span className="font-medium">{dialog.target.name}</span>:
          </p>
          <CopyField value={temporaryPassword} label="Passwort" />
          <p className="text-sm text-muted-foreground">
            Es wird nur jetzt angezeigt. Gib es weiter; ändern lässt es sich danach im Profil.
          </p>
        </AdminFormDialog>
      )}
      {(dialog?.kind === 'disable' || dialog?.kind === 'enable') && (
        <AdminConfirmDialog
          key={dialog.key}
          open={dialog.open}
          onClose={dialogs.close}
          title={dialog.kind === 'disable' ? `${dialog.target.name} sperren?` : `${dialog.target.name} entsperren?`}
          description={
            dialog.kind === 'disable'
              ? 'Die Person wird überall abgemeldet und kann sich nicht mehr anmelden. Ihre Rezepte bleiben.'
              : 'Die Person kann sich wieder anmelden.'
          }
          confirmLabel={dialog.kind === 'disable' ? 'Sperren' : 'Entsperren'}
          destructive={dialog.kind === 'disable'}
          failedText={dialog.kind === 'disable' ? 'Sperren hat nicht geklappt.' : 'Entsperren hat nicht geklappt.'}
          onConfirm={async () => {
            const id = dialog.target.id
            replace(dialog.kind === 'disable' ? await foodly.admin.disableUser(id) : await foodly.admin.enableUser(id))
            dialogs.close()
          }}
          onCloseAutoFocus={dialogs.restoreFocus}
        />
      )}
    </>
  )
}

function Tag({ children, destructive = false }: { children: string; destructive?: boolean }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-sm px-1.5 text-xs font-medium',
        destructive ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground',
      )}
    >
      {children}
    </span>
  )
}

function EditUserDialog({
  open,
  user,
  onClose,
  onSaved,
  onCloseAutoFocus,
}: {
  open: boolean
  user: AdminUser
  onClose: () => void
  onSaved: (user: AdminUser) => void
  onCloseAutoFocus: (e: Event) => void
}) {
  const nameId = useId()
  const emailId = useId()
  const nameErrorId = useId()
  const emailErrorId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const onOpenAutoFocus = useFocusOnOpen(nameRef)
  const [name, setName] = useState(user.name)
  const [email, setEmail] = useState(user.email)
  const [nameError, setNameError] = useState<string | null>(null)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)
  const reportAdminOnly = useReportAdminOnly()

  const submit = async () => {
    if (inFlight.current) return
    const n = name.trim()
    const m = email.trim()
    const badName = n === '' ? 'Gib einen Namen ein.' : [...n].length > NAME_MAX ? 'Höchstens 60 Zeichen.' : null
    const badEmail = !EMAIL_SHAPE.test(m) || m.length > EMAIL_MAX ? 'Gib eine gültige E-Mail-Adresse ein.' : null
    setNameError(badName)
    setEmailError(badEmail)
    if (badName || badEmail) return
    const patch = { ...(n !== user.name && { name: n }), ...(m !== user.email && { email: m }) }
    if (Object.keys(patch).length === 0) {
      onClose()
      return
    }
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      onSaved(await foodly.admin.updateUser(user.id, patch))
      onClose()
    } catch (e) {
      reportAdminOnly(e)
      // 409: the address belongs to someone else; 422 means the backend's checks disagree with ours.
      if (e instanceof ApiError && e.status === 409 && e.code === 'CONFLICT')
        setEmailError('Diese E-Mail ist schon vergeben.')
      else if (e instanceof ApiError && e.status === 422 && e.code === 'UNPROCESSABLE')
        setError('Name oder E-Mail ist ungültig.')
      else setError(errorMessage(e, 'Speichern hat nicht geklappt. Bitte versuch es noch einmal.'))
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <AdminFormDialog
      open={open}
      onClose={onClose}
      title="Person bearbeiten"
      description={`Name und E-Mail von ${user.name}`}
      submitLabel="Speichern"
      pending={pending}
      error={error}
      onSubmit={() => void submit()}
      onOpenAutoFocus={onOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <Field id={nameId} label="Name" error={nameError} errorId={nameErrorId}>
        <Input
          ref={nameRef}
          id={nameId}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={NAME_MAX}
          autoComplete="off"
          disabled={pending}
          aria-invalid={nameError !== null || undefined}
          aria-describedby={nameError ? nameErrorId : undefined}
        />
      </Field>
      <Field id={emailId} label="E-Mail" error={emailError} errorId={emailErrorId}>
        <Input
          id={emailId}
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            setEmailError(null)
          }}
          maxLength={EMAIL_MAX}
          autoComplete="off"
          disabled={pending}
          aria-invalid={emailError !== null || undefined}
          aria-describedby={emailError ? emailErrorId : undefined}
        />
      </Field>
    </AdminFormDialog>
  )
}
