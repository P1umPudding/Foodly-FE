// „Gruppen“ on the admin page (#603): every group, searchable by name; rename, members, owner and delete from the
// row's ⋯. The backend applies the rules of the normal group routes (names, at most 50 members, owner is a member).
import { useId, useRef, useState } from 'react'
import { Crown, Pencil, Trash2, UserPlus, Users } from 'lucide-react'
import { Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, cn } from '@postxl/ui-components'
import { foodly } from '../../api'
import { ApiError } from '../../api/http'
import type { AdminGroup, GroupId, UserId } from '../../api/protocol'
import { useCurrentUserId, useUser, useUsers } from '../../catalog/CatalogProvider'
import { useFocusOnOpen } from '../../hooks/useFocusOnOpen'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useOffline } from '../../hooks/useOffline'
import { usePagedList } from '../../hooks/usePagedList'
import { errorMessage } from '../../lib/errorMessage'
import { GROUP_MEMBERS_MAX, GROUP_NAME_MAX } from '../group/GroupEditDialog'
import { memberCount } from '../group/GroupRows'
import { PeoplePicker, type PickedPerson } from '../people/PeoplePicker'
import { ROW_DIVIDER } from '../rowDivider'
import { AdminConfirmDialog } from './AdminConfirmDialog'
import { AdminField } from './AdminField'
import { AdminFormDialog } from './AdminFormDialog'
import { AdminList, useAdminSearch } from './AdminList'
import { AdminRowMenu } from './AdminRowMenu'
import { countText } from './format'
import { useReportAdminOnly } from './adminOnly'
import { useRowDialogs } from './useRowDialogs'

type Kind = 'rename' | 'members' | 'owner' | 'delete'

const SAVE_FAILED = 'Speichern hat nicht geklappt. Bitte versuch es noch einmal.'

export function AdminGroups() {
  const onAdminOnly = useReportAdminOnly()
  const offline = useOffline()
  const offlineHintId = useId()
  const search = useAdminSearch()
  const list = usePagedList(
    (page) =>
      foodly.admin.listGroups(search.q, page).catch((e: unknown) => {
        onAdminOnly(e)
        throw e
      }),
    search.q,
    (g) => g.id,
  )
  const dialogs = useRowDialogs<Kind, AdminGroup, GroupId>((g) => g.id)
  const replace = (saved: AdminGroup) => list.update((items) => items.map((g) => (g.id === saved.id ? saved : g)))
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
        searchLabel="Gruppe suchen"
        label="Gruppen"
        noun="Gruppen"
        emptyIcon={Users}
      >
        {(group) => (
          <li key={group.id} className={cn(ROW_DIVIDER, 'flex items-center gap-1 pr-1')}>
            <div className="min-w-0 flex-1 px-3 py-2.5">
              <p className="truncate font-medium">{group.name}</p>
              <p className="truncate text-sm text-muted-foreground tabular-nums">
                <OwnerName id={group.ownerId} /> · {memberCount(group.memberIds.length + 1)} ·{' '}
                {countText(group.recipeCount, 'Rezept', 'Rezepte')}
              </p>
            </div>
            <AdminRowMenu
              label={group.name}
              disabled={offline}
              disabledHintId={offlineHintId}
              triggerRef={dialogs.triggerRef(group.id)}
              items={[
                { label: 'Umbenennen', icon: Pencil, onSelect: () => dialogs.open('rename', group) },
                { label: 'Mitglieder bearbeiten', icon: UserPlus, onSelect: () => dialogs.open('members', group) },
                { label: 'Besitzer wechseln', icon: Crown, onSelect: () => dialogs.open('owner', group) },
                { label: 'Löschen', icon: Trash2, destructive: true, onSelect: () => dialogs.open('delete', group) },
              ]}
            />
          </li>
        )}
      </AdminList>

      {dialog?.kind === 'rename' && (
        <RenameDialog
          key={dialog.key}
          open={dialog.open}
          group={dialog.target}
          onClose={dialogs.close}
          onSaved={replace}
          onCloseAutoFocus={dialogs.restoreFocus}
        />
      )}
      {dialog?.kind === 'members' && (
        <MembersDialog
          key={dialog.key}
          open={dialog.open}
          group={dialog.target}
          onClose={dialogs.close}
          onSaved={replace}
          onCloseAutoFocus={dialogs.restoreFocus}
        />
      )}
      {dialog?.kind === 'owner' && (
        <OwnerDialog
          key={dialog.key}
          open={dialog.open}
          group={dialog.target}
          onClose={dialogs.close}
          onSaved={replace}
          onCloseAutoFocus={dialogs.restoreFocus}
        />
      )}
      {dialog?.kind === 'delete' && (
        <AdminConfirmDialog
          key={dialog.key}
          open={dialog.open}
          onClose={dialogs.close}
          title={`„${dialog.target.name}“ löschen?`}
          description={
            dialog.target.recipeCount === 0
              ? 'Mit der Gruppe sind keine Rezepte geteilt.'
              : `${countText(dialog.target.recipeCount, 'Rezept ist', 'Rezepte sind')} mit der Gruppe geteilt. Freigaben an diese Gruppe fallen weg.`
          }
          confirmLabel="Löschen"
          destructive
          failedText="Löschen hat nicht geklappt."
          onConfirm={async () => {
            const gone = dialog.target.id
            await foodly.admin.deleteGroup(gone)
            list.update((items) => items.filter((g) => g.id !== gone))
            dialogs.close()
          }}
          onCloseAutoFocus={dialogs.restoreFocus}
        />
      )}
    </>
  )
}

// „von Anna“ once the name is known; an id says nothing.
function OwnerName({ id }: { id: UserId }) {
  const owner = useUser(id)
  return <>{owner ? `von ${owner.name}` : 'Besitzer wird geladen'}</>
}

type DialogProps = {
  open: boolean
  group: AdminGroup
  onClose: () => void
  onSaved: (group: AdminGroup) => void
  onCloseAutoFocus: (e: Event) => void
}

// The save of every group dialog: one request at a time, field errors by the caller's `fieldError`, else the alert.
function useSave(onSaved: (group: AdminGroup) => void, onClose: () => void) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const reportAdminOnly = useReportAdminOnly()
  const save = async (run: () => Promise<AdminGroup>, fieldError?: (e: unknown) => boolean) => {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      onSaved(await run())
      onClose()
    } catch (e) {
      reportAdminOnly(e)
      if (!fieldError?.(e)) setError(errorMessage(e, SAVE_FAILED))
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }
  return { pending, error, save }
}

const isUnprocessable = (e: unknown) => e instanceof ApiError && e.status === 422 && e.code === 'UNPROCESSABLE'

function RenameDialog({ open, group, onClose, onSaved, onCloseAutoFocus }: DialogProps) {
  const id = useId()
  const errorId = useId()
  const ref = useRef<HTMLInputElement>(null)
  const onOpenAutoFocus = useFocusOnOpen(ref)
  const [name, setName] = useState(group.name)
  const [nameError, setNameError] = useState<string | null>(null)
  const { pending, error, save } = useSave(onSaved, onClose)
  return (
    <AdminFormDialog
      open={open}
      onClose={onClose}
      title="Gruppe umbenennen"
      description={`Neuer Name für „${group.name}“`}
      submitLabel="Speichern"
      pending={pending}
      error={error}
      onSubmit={() => {
        const trimmed = name.trim()
        if (trimmed === '') return setNameError('Gib der Gruppe einen Namen.')
        void save(
          () => foodly.admin.renameGroup(group.id, trimmed),
          (e) => isUnprocessable(e) && (setNameError('Der Name ist ungültig (1 bis 60 Zeichen).'), true),
        )
      }}
      onOpenAutoFocus={onOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <AdminField id={id} label="Name" error={nameError} errorId={errorId}>
        <Input
          ref={ref}
          id={id}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setNameError(null)
          }}
          maxLength={GROUP_NAME_MAX}
          autoComplete="off"
          disabled={pending}
          aria-invalid={nameError !== null || undefined}
          aria-describedby={nameError ? errorId : undefined}
        />
      </AdminField>
    </AdminFormDialog>
  )
}

// Roles don't exist in a group; the picker just needs one.
const asPeople = (ids: UserId[]): PickedPerson[] => ids.map((id) => ({ id, role: 'viewer', initialRole: 'viewer' }))

function MembersDialog({ open, group, onClose, onSaved, onCloseAutoFocus }: DialogProps) {
  const me = useCurrentUserId()
  const searchRef = useRef<HTMLInputElement>(null)
  const onOpenAutoFocus = useFocusOnOpen(searchRef)
  const isDesktop = useIsDesktop()
  const [people, setPeople] = useState(() => asPeople(group.memberIds))
  const [membersError, setMembersError] = useState<string | null>(null)
  const { pending, error, save } = useSave(onSaved, onClose)
  const tooMany = people.length > GROUP_MEMBERS_MAX
  return (
    <AdminFormDialog
      open={open}
      onClose={onClose}
      title="Mitglieder bearbeiten"
      description={`Mitglieder von „${group.name}“`}
      submitLabel="Speichern"
      pending={pending}
      error={error}
      onSubmit={() => {
        if (tooMany) return
        void save(
          () =>
            foodly.admin.setGroupMembers(
              group.id,
              people.map((p) => p.id),
            ),
          (e) => isUnprocessable(e) && (setMembersError('Diese Mitglieder lassen sich nicht speichern.'), true),
        )
      }}
      // The sheet's first focusable is its ✕; with a mouse start in the search instead (as GroupEditDialog does with the name).
      onOpenAutoFocus={onOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <PeoplePicker
        owner={group.ownerId}
        ownerIsMe={group.ownerId === me}
        searchRef={searchRef}
        people={people}
        onChange={(next) => {
          setPeople(next)
          setMembersError(null)
        }}
        roles={false}
        disabled={pending}
        listLabel="Mitglieder"
        listClassName={isDesktop ? 'max-h-64 overflow-y-auto' : undefined}
      />
      {(tooMany || membersError) && (
        <p role="alert" className="text-sm text-destructive">
          {tooMany ? `Eine Gruppe hat höchstens ${GROUP_MEMBERS_MAX} Mitglieder.` : membersError}
        </p>
      )}
    </AdminFormDialog>
  )
}

function OwnerDialog({ open, group, onClose, onSaved, onCloseAutoFocus }: DialogProps) {
  const id = useId()
  const errorId = useId()
  const members = useUsers(group.memberIds)
  const [next, setNext] = useState<string>('')
  const [ownerError, setOwnerError] = useState<string | null>(null)
  const { pending, error, save } = useSave(onSaved, onClose)
  const nameOf = (userId: UserId) => members.find((u) => u.id === userId)?.name ?? 'Unbekannte Person'
  return (
    <AdminFormDialog
      open={open}
      onClose={onClose}
      title="Besitzer wechseln"
      description={`Neuer Besitzer für „${group.name}“`}
      submitLabel={group.memberIds.length === 0 ? null : 'Übertragen'}
      pending={pending}
      error={error}
      onSubmit={() => {
        if (next === '') return setOwnerError('Wähle ein Mitglied aus.')
        void save(
          () => foodly.admin.setGroupOwner(group.id, Number(next)),
          (e) => isUnprocessable(e) && (setOwnerError('Neuer Besitzer muss Mitglied sein.'), true),
        )
      }}
      onOpenAutoFocus={(e) => {
        const trigger = document.getElementById(id)
        if (!trigger) return
        e.preventDefault()
        trigger.focus()
      }}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {group.memberIds.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Die Gruppe hat noch keine Mitglieder. Füge erst jemanden hinzu, der sie übernehmen kann.
        </p>
      ) : (
        <AdminField id={id} label="Neuer Besitzer" error={ownerError} errorId={errorId}>
          <Select
            value={next}
            onValueChange={(v) => {
              setNext(v)
              setOwnerError(null)
            }}
            disabled={pending}
          >
            <SelectTrigger
              id={id}
              className="w-full touch:h-10"
              aria-invalid={ownerError !== null || undefined}
              aria-describedby={ownerError ? errorId : undefined}
            >
              <SelectValue placeholder="Mitglied wählen" />
            </SelectTrigger>
            <SelectContent>
              {group.memberIds.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {nameOf(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </AdminField>
      )}
      <p className="text-sm text-muted-foreground">Der bisherige Besitzer bleibt Mitglied.</p>
    </AdminFormDialog>
  )
}
