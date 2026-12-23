// „Einkauf“ (Phase 11, #823): one shopping list, personal or a group's, beside the column of all lists (desktop) or
// under a title that switches between them (phone). /shopping forwards to the list opened last, otherwise to the first.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  toast,
} from '@postxl/ui-components'
import { MoreHorizontal, Pencil, Plus, ShoppingCart, Trash2 } from 'lucide-react'
import { foodly } from '../api'
import type { ShoppingList } from '../api/protocol'
import { useCurrentUserId } from '../catalog/CatalogProvider'
import { PageTitle } from '../components/PageTitle'
import { GroupMark } from '../components/planner/GroupMark'
import { Page } from '../components/shell/Page'
import { parseNumericId } from '../components/shell/nav'
import { DeleteShoppingListDialog } from '../components/shopping/DeleteShoppingListDialog'
import { ListSwitcher } from '../components/shopping/ListSwitcher'
import { ShoppingItems } from '../components/shopping/ShoppingItems'
import { ShoppingListDialog } from '../components/shopping/ShoppingListDialog'
import { ShoppingListRows } from '../components/shopping/ShoppingListRows'
import { ListSkeleton, ListsSkeleton } from '../components/shopping/ShoppingSkeleton'
import { EmptyState, ErrorState } from '../components/StateCard'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/Tooltip'
import { TriggerButton } from '../components/TriggerButton'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { useRequest } from '../hooks/useRequest'
import { userErrorText } from '../lib/errorMessage'
import { listToOpen, rememberLastList } from '../shopping/lists'
import { useListPolling } from '../shopping/useListPolling'
import { useShoppingList } from '../shopping/useShoppingList'
import { useShoppingLists } from '../shopping/useShoppingLists'
import { useOnReconnect, useShoppingOffline } from '../shopping/useShoppingOffline'

// `list` outlives `open`, so a closing dialog keeps its list during the exit animation; `key` is new per opening.
type DialogState = { kind: 'new' | 'rename' | 'delete'; list: ShoppingList | null; open: boolean; key: number }

export function Shopping() {
  const { id: idParam } = useParams()
  const id = parseNumericId(idParam)
  const isDesktop = useIsDesktop()
  const navigate = useNavigate()
  const userId = useCurrentUserId()
  const { offline, keepsLists } = useShoppingOffline()
  const offlineHintId = useId()
  const listsHeadingId = useId()

  const lists = useShoppingLists(userId)
  const groupsRequest = useRequest(() => foodly.listGroups(), [userId])
  // Failed groups count as none here: a group's list then reads „Gruppe“ without the name.
  const groups = groupsRequest.data ?? []
  const list = useShoppingList(id, userId)
  useListPolling(list.data, list.put, list.markGone)
  const gone = list.status === 'gone' || (idParam !== undefined && id === null)

  // What could not be loaded without network.
  const { status: listsStatus, reload: reloadLists } = lists
  const { status: listStatus, reload: reloadList } = list
  const { status: groupsStatus, reload: reloadGroups } = groupsRequest
  useOnReconnect(
    offline,
    useCallback(() => {
      if (listsStatus === 'error') reloadLists()
      if (listStatus === 'error') reloadList()
      if (groupsStatus === 'error') reloadGroups()
    }, [listsStatus, reloadLists, listStatus, reloadList, groupsStatus, reloadGroups]),
  )

  const { put: putSummary, drop } = lists
  useEffect(() => {
    if (!list.data) return
    rememberLastList(userId, list.data.id)
    // The loaded list is newer than the overview; also once the overview arrives after it.
    putSummary(list.data)
  }, [list.data, userId, putSummary, lists.status])
  useEffect(() => {
    if (list.status === 'gone' && id !== null) drop(id)
  }, [list.status, id, drop, lists.status])

  const [dialog, setDialog] = useState<DialogState | null>(null)
  const openings = useRef(0)
  const newButton = useRef<HTMLButtonElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const switcher = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLDivElement>(null)
  // Umbenennen/Löschen: the dialog places focus itself, so the menu must not put it back on the ⋯ first.
  const menuHandsOffFocus = useRef(false)
  const openDialog = (kind: DialogState['kind'], target: ShoppingList | null) => {
    listLeft.current = false
    setDialog({ kind, list: target, open: true, key: ++openings.current })
  }
  const closeDialog = () => setDialog((d) => (d ? { ...d, open: false } : d))
  // The ⋯ belongs to one list and goes with it (deleted, another list loading); the others outlast a change of list.
  const listLeft = useRef(false)
  const restoreFocus = (e: Event) => {
    e.preventDefault()
    const ownButton = dialog?.kind === 'new' || listLeft.current ? null : menuButton.current
    ;(ownButton ?? newButton.current ?? switcher.current ?? content.current)?.focus()
  }

  // Browser Back under an open „Umbenennen“ or „Löschen“: the dialog is about the list just left.
  const shownId = useRef(id)
  useEffect(() => {
    shownId.current = id
    setDialog((d) => {
      if (!d?.open || !d.list || d.list.id === id) return d
      listLeft.current = true
      return { ...d, open: false }
    })
  }, [id])

  const forwardTo = idParam === undefined && lists.status === 'ready' ? listToOpen(userId, lists.data) : null
  // The phone's title switches lists, so it also stands while the list loads, failed or is gone.
  const showsHeader = list.data !== null || (!isDesktop && (idParam !== undefined || forwardTo !== null))
  const noLists = lists.status === 'ready' && lists.data.length === 0
  const newListButton = (
    // aria-disabled offline, not disabled: focus returns here when the dialog closes.
    <TriggerButton
      ref={newButton}
      size="sm"
      className="gap-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      aria-disabled={offline || undefined}
      aria-describedby={offline ? offlineHintId : undefined}
      onClick={() => {
        if (!offline) openDialog('new', null)
      }}
    >
      Neue Liste
    </TriggerButton>
  )

  const menu = list.data && (
    // Not modal: a modal menu opening a modal dialog can leave pointer-events: none on the body.
    <DropdownMenu modal={false}>
      <Tooltip>
        {/* Menu trigger outside: postxl's DropdownMenuTrigger doesn't forward refs. */}
        <DropdownMenuTrigger asChild>
          <TooltipTrigger asChild>
            <TriggerButton
              ref={menuButton}
              variant="ghost"
              size="iconSm"
              className="shrink-0 touch:size-11"
              aria-label={`Aktionen für „${list.data.name}“`}
            >
              <MoreHorizontal aria-hidden className="size-4" />
            </TriggerButton>
          </TooltipTrigger>
        </DropdownMenuTrigger>
        <TooltipContent>Aktionen</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(e) => {
          if (!menuHandsOffFocus.current) return
          menuHandsOffFocus.current = false
          e.preventDefault()
        }}
      >
        <DropdownMenuItem
          className="gap-2 touch:min-h-10"
          disabled={offline}
          aria-describedby={offline ? offlineHintId : undefined}
          onSelect={() => {
            menuHandsOffFocus.current = true
            openDialog('rename', list.data)
          }}
        >
          <Pencil aria-hidden className="size-4" />
          Umbenennen
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          className="gap-2 touch:min-h-10"
          disabled={offline}
          aria-describedby={offline ? offlineHintId : undefined}
          onSelect={() => {
            menuHandsOffFocus.current = true
            openDialog('delete', list.data)
          }}
        >
          <Trash2 aria-hidden className="size-4" />
          Löschen
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const listArea = gone ? (
    <EmptyState
      icon={ShoppingCart}
      title="Diese Liste gibt es nicht mehr"
      description="Sie wurde gelöscht, oder du bist nicht mehr in der Gruppe."
      action={
        <Button variant="outline" size="sm" onClick={() => void navigate('/shopping', { replace: true })}>
          Zu den Listen
        </Button>
      }
    />
  ) : idParam === undefined ? (
    lists.status === 'loading' || forwardTo !== null ? (
      <ListSkeleton />
    ) : lists.status === 'error' ? (
      <ErrorState
        title="Listen konnten nicht geladen werden"
        description={userErrorText(lists.error)}
        onRetry={lists.reload}
      />
    ) : (
      <EmptyState
        icon={ShoppingCart}
        title="Noch keine Einkaufsliste"
        description="Leg eine für dich an oder gemeinsam für eine Gruppe."
        action={newListButton}
      />
    )
  ) : list.status === 'error' && offline ? (
    <EmptyState
      icon={ShoppingCart}
      title="Diese Liste ist offline nicht verfügbar"
      description={keepsLists ? 'Sie ist auf diesem Gerät nicht gespeichert.' : 'Sie lädt, sobald du wieder Netz hast.'}
      // The browser may report a connection although requests fail; then no event says when to try again.
      action={
        <Button variant="outline" size="sm" onClick={list.reload}>
          Erneut versuchen
        </Button>
      }
    />
  ) : list.status === 'error' ? (
    <ErrorState
      title="Liste konnte nicht geladen werden"
      description={userErrorText(list.error)}
      onRetry={list.reload}
    />
  ) : list.data ? (
    <ShoppingItems
      key={list.data.id}
      list={list.data}
      groups={groups}
      offline={offline}
      canTick={!offline || keepsLists}
      tickHintId={offline ? offlineHintId : undefined}
      actions={list}
      onFocusLost={() => content.current?.focus()}
    />
  ) : (
    <ListSkeleton withTitle={isDesktop} />
  )

  return (
    <Page className="pb-10 phone:pb-24">
      {forwardTo !== null && <Navigate to={`/shopping/${forwardTo}`} replace />}
      {!showsHeader && <h1 className="sr-only">Einkauf</h1>}
      {offline && (
        <p id={offlineHintId} className="mb-4 text-sm text-muted-foreground">
          {keepsLists ? (
            'Offline kannst du abhaken. Listen und Artikel lassen sich erst mit Netz wieder ändern.'
          ) : (
            <>
              Offline kannst du hier nichts abhaken. Dafür muss Foodly Einkaufslisten auf dem Gerät speichern:{' '}
              <Link to="/profile" className="font-medium text-foreground underline underline-offset-4">
                Offline-Einstellungen
              </Link>
            </>
          )}
        </p>
      )}
      <div className="flex gap-8">
        {/* Without any list the empty card stands alone, with its own „Neue Liste“. */}
        {isDesktop && !(noLists && idParam === undefined) && (
          <nav aria-labelledby={listsHeadingId} className="w-56 shrink-0">
            <div className="mb-1 flex items-center justify-between pl-2">
              <h2 id={listsHeadingId} className="text-sm font-semibold">
                Listen
              </h2>
              <Tooltip>
                <TooltipTrigger asChild>
                  <TriggerButton
                    ref={newButton}
                    variant="ghost"
                    size="iconSm"
                    aria-label="Neue Liste"
                    aria-disabled={offline || undefined}
                    aria-describedby={offline ? offlineHintId : undefined}
                    className="touch:size-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                    onClick={() => {
                      if (!offline) openDialog('new', null)
                    }}
                  >
                    <Plus aria-hidden className="size-4" />
                  </TriggerButton>
                </TooltipTrigger>
                <TooltipContent>Neue Liste</TooltipContent>
              </Tooltip>
            </div>
            {lists.status === 'loading' && <ListsSkeleton />}
            {/* On /shopping the main area reports the same failure. */}
            {lists.status === 'error' && idParam !== undefined && (
              <ErrorState compact title="Listen konnten nicht geladen werden" onRetry={lists.reload} />
            )}
            {lists.status === 'ready' && <ShoppingListRows lists={lists.data} groups={groups} current={id} />}
          </nav>
        )}
        <div
          ref={content}
          tabIndex={-1}
          className="min-w-0 flex-1 outline-none"
          aria-busy={!gone && idParam !== undefined && list.status === 'loading'}
        >
          {showsHeader && (
            <ListHeader
              title={
                isDesktop ? (
                  list.data?.name
                ) : (
                  <ListSwitcher
                    triggerRef={switcher}
                    name={
                      list.data?.name ?? lists.data?.find((l) => l.id === (id ?? forwardTo))?.name ?? 'Einkaufslisten'
                    }
                    lists={lists}
                    groups={groups}
                    current={id}
                    offline={offline}
                    onNew={() => openDialog('new', null)}
                  />
                )
              }
              list={list.data}
              groupName={groups.find((g) => g.id === list.data?.groupId)?.name}
              menu={menu}
            />
          )}
          {listArea}
        </div>
      </div>

      {(dialog?.kind === 'new' || dialog?.kind === 'rename') && (
        <ShoppingListDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          list={dialog.list}
          groups={groupsRequest}
          onSaved={(saved) => {
            closeDialog()
            putSummary(saved)
            if (dialog.kind === 'new') void navigate(`/shopping/${saved.id}`)
            else list.put(saved)
          }}
          onGone={() => {
            closeDialog()
            if (dialog.list) list.markGone(dialog.list.id)
          }}
          onCloseAutoFocus={restoreFocus}
        />
      )}
      {dialog?.kind === 'delete' && dialog.list && (
        <DeleteShoppingListDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          list={dialog.list}
          onDeleted={() => {
            closeDialog()
            toast.success('Liste gelöscht')
            if (!dialog.list) return
            drop(dialog.list.id)
            // Back may have led to another list while the request ran; that one stays.
            if (shownId.current !== dialog.list.id) return
            listLeft.current = true
            // replace: Back must not lead to the deleted list.
            void navigate('/shopping', { replace: true })
          }}
          onCloseAutoFocus={restoreFocus}
        />
      )}
    </Page>
  )
}

// Title, „2 von 4 offen“ and the ⋯ menu; without a loaded list (phone) only the title.
function ListHeader({
  title,
  list,
  groupName,
  menu,
}: {
  title: ReactNode
  list: ShoppingList | null
  groupName: string | undefined
  menu: ReactNode
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-2">
      <div className="flex min-w-0 flex-col gap-0.5">
        <PageTitle className="min-w-0">{title}</PageTitle>
        {list && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 text-sm text-muted-foreground tabular-nums">
            <span>
              {list.items.filter((i) => !i.checked).length} von {list.items.length} offen
            </span>
            {list.groupId !== null && <GroupMark asText name={groupName} />}
          </div>
        )}
      </div>
      {menu}
    </div>
  )
}
