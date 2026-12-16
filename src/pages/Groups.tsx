// „Gruppen“ (#495): every group I own or am a member of, from the sidebar and tab bar. „Neue Gruppe“ leads to the new
// group's page like on the start page; the owner edits or deletes a group from its row's ⋯ menu, members only see it.
import { useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/Tooltip'
import { MoreHorizontal, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { foodly } from '../api'
import type { Group, GroupId } from '../api/protocol'
import { useCurrentUserId } from '../catalog/CatalogProvider'
import { DeleteGroupDialog } from '../components/group/DeleteGroupDialog'
import { GroupEditDialog } from '../components/group/GroupEditDialog'
import { GroupRow, GroupRows, GroupRowsSkeleton, byGroupName } from '../components/group/GroupRows'
import { Page } from '../components/shell/Page'
import { SectionHeader } from '../components/SectionHeader'
import { EmptyState, ErrorState } from '../components/StateCard'
import { TriggerButton } from '../components/TriggerButton'
import { useOffline } from '../hooks/useOffline'
import { useRequest } from '../hooks/useRequest'
import { userErrorText } from '../lib/errorMessage'

// `target` outlives `open`, so a closing dialog keeps its group during the exit animation; `key` is new per opening,
// so the dialog starts from scratch. A null target creates a group.
type DialogState = { kind: 'edit' | 'delete'; target: Group | null; open: boolean; key: number }

export function Groups() {
  const userId = useCurrentUserId()
  const navigate = useNavigate()
  const { status, data, error, reload } = useRequest(() => foodly.listGroups(), [userId])
  // Edits and deletions from this page, applied to the loaded list without a refetch; a reload starts from the
  // server's list again.
  const [local, setLocal] = useState<{ base: Group[]; list: Group[] } | null>(null)
  const loaded = local && local.base === data ? local.list : data
  const groups = loaded ? [...loaded].sort(byGroupName) : []
  const update = (change: (list: Group[]) => Group[]) => {
    if (data && loaded) setLocal({ base: data, list: change(loaded) })
  }

  // Create, edit and delete need the server, as on the group page.
  const offline = useOffline()
  const offlineHintId = useId()
  const headingId = useId()

  const [dialog, setDialog] = useState<DialogState | null>(null)
  const openings = useRef(0)
  const newButton = useRef<HTMLButtonElement>(null)
  const menuTriggers = useRef(new Map<GroupId, HTMLButtonElement>())
  // Bearbeiten/Löschen: the dialog places focus itself, so the menu must not put it back on the ⋯ first.
  const menuHandsOffFocus = useRef(false)
  const created = useRef(false)

  const openDialog = (kind: DialogState['kind'], target: Group | null) => {
    created.current = false
    setDialog({ kind, target, open: true, key: ++openings.current })
  }
  const closeDialog = () => setDialog((d) => (d ? { ...d, open: false } : d))
  // Back to the row's ⋯, or, when there is no such row (deleted, or a new group), to „Neue Gruppe“.
  const restoreFocus = (e: Event) => {
    e.preventDefault()
    if (created.current) return
    const target = dialog?.target
    const trigger = target ? menuTriggers.current.get(target.id) : undefined
    ;(trigger ?? newButton.current)?.focus()
  }

  const newGroupButton = (
    // aria-disabled offline, not disabled: focus falls back to this button when a dialog closes.
    <TriggerButton
      ref={newButton}
      variant="outline"
      size="sm"
      className="gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      aria-disabled={offline || undefined}
      aria-describedby={offline ? offlineHintId : undefined}
      onClick={() => {
        if (!offline) openDialog('edit', null)
      }}
    >
      <Plus aria-hidden className="size-4" />
      Neue Gruppe
    </TriggerButton>
  )

  const ready = status === 'ready'

  return (
    <Page className="pb-10 phone:pb-24">
      <h1 className="sr-only">Gruppen</h1>

      <section
        aria-labelledby={headingId}
        aria-busy={status === 'loading'}
        className="flex max-w-[640px] flex-col gap-3"
      >
        {/* Not while loading (nothing to compare against yet) nor beside the empty card, which carries its own. */}
        <SectionHeader
          id={headingId}
          title="Meine Gruppen"
          action={status === 'error' || (ready && groups.length > 0) ? newGroupButton : undefined}
        />
        <p className="-mt-1 text-sm text-muted-foreground">
          Mit einer Gruppe teilst du Rezepte mit mehreren Leuten auf einmal. Nur wer eine Gruppe angelegt hat, kann sie
          bearbeiten.
        </p>
        {offline && (
          <p id={offlineHintId} className="text-sm text-muted-foreground">
            Gruppen anlegen, bearbeiten und löschen ist offline nicht möglich.
          </p>
        )}

        {status === 'loading' && <GroupRowsSkeleton rows={3} testId="groups-page-skeleton" />}

        {status === 'error' && (
          <ErrorState
            title="Gruppen konnten nicht geladen werden"
            description={userErrorText(error)}
            onRetry={reload}
          />
        )}

        {ready && groups.length === 0 && (
          <EmptyState
            icon={Users}
            title="Noch keine Gruppen"
            description="Leg eine an und teile Rezepte mit allen darin auf einmal."
            action={newGroupButton}
          />
        )}

        {ready && groups.length > 0 && (
          <GroupRows label="Meine Gruppen">
            {groups.map((g) => (
              <GroupRow
                key={g.id}
                group={g}
                me={userId}
                actions={
                  userId !== null && g.owner === userId ? (
                    <OwnerMenu
                      group={g}
                      offline={offline}
                      offlineHintId={offlineHintId}
                      triggerRef={(el) => {
                        if (el) menuTriggers.current.set(g.id, el)
                        else menuTriggers.current.delete(g.id)
                      }}
                      onCloseAutoFocus={(e) => {
                        if (!menuHandsOffFocus.current) return
                        menuHandsOffFocus.current = false
                        e.preventDefault()
                      }}
                      onOpen={(kind) => {
                        menuHandsOffFocus.current = true
                        openDialog(kind, g)
                      }}
                    />
                  ) : undefined
                }
              />
            ))}
          </GroupRows>
        )}
      </section>

      {dialog?.kind === 'edit' && userId !== null && (
        <GroupEditDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          group={dialog.target}
          me={userId}
          onSaved={(saved) => {
            if (dialog.target === null) {
              created.current = true
              void navigate(`/groups/${saved.id}`)
              return
            }
            update((list) => list.map((g) => (g.id === saved.id ? saved : g)))
          }}
          onCloseAutoFocus={restoreFocus}
        />
      )}
      {dialog?.kind === 'delete' && dialog.target && (
        <DeleteGroupDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          group={dialog.target}
          onDeleted={() => {
            const gone = dialog.target?.id
            update((list) => list.filter((g) => g.id !== gone))
            closeDialog()
          }}
          onCloseAutoFocus={restoreFocus}
        />
      )}
    </Page>
  )
}

function OwnerMenu({
  group,
  offline,
  offlineHintId,
  triggerRef,
  onCloseAutoFocus,
  onOpen,
}: {
  group: Group
  offline: boolean
  offlineHintId: string
  triggerRef: (el: HTMLButtonElement | null) => void
  onCloseAutoFocus: (e: Event) => void
  onOpen: (kind: 'edit' | 'delete') => void
}) {
  return (
    // Not modal: a modal menu opening a modal dialog can leave pointer-events: none on the body.
    <DropdownMenu modal={false}>
      <Tooltip>
        {/* Menu trigger outside: postxl's DropdownMenuTrigger doesn't forward refs. */}
        <DropdownMenuTrigger asChild>
          <TooltipTrigger asChild>
            <TriggerButton
              ref={triggerRef}
              variant="ghost"
              size="iconSm"
              className="shrink-0 touch:size-10"
              aria-label={`Aktionen für „${group.name}“`}
            >
              <MoreHorizontal aria-hidden className="size-4" />
            </TriggerButton>
          </TooltipTrigger>
        </DropdownMenuTrigger>
        <TooltipContent>Aktionen</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" onCloseAutoFocus={onCloseAutoFocus}>
        <DropdownMenuItem
          className="gap-2 touch:min-h-10"
          disabled={offline}
          aria-describedby={offline ? offlineHintId : undefined}
          onSelect={() => onOpen('edit')}
        >
          <Pencil aria-hidden className="size-4" />
          Bearbeiten
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          className="gap-2 touch:min-h-10"
          disabled={offline}
          aria-describedby={offline ? offlineHintId : undefined}
          onSelect={() => onOpen('delete')}
        >
          <Trash2 aria-hidden className="size-4" />
          Löschen
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
