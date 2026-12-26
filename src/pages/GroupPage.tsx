// One group (#481): head like the category page, the members as an avatar row, and the group's recipes — those shared
// with the group (`filters.group`), listed like on the category page. Only the owner edits or
// deletes the group; a member can leave it (#544). Unknown or not mine → NotFound.
import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Avatar, AvatarFallback, AvatarImage, Button, cn, toast } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/Tooltip'
import { LogOut, Pencil, Search, Share2, Trash2, Users } from 'lucide-react'
import { foodly } from '../api'
import { userImageSrc } from '../api/assets'
import type { Group, UserId } from '../api/protocol'
import { canViewRecipe, groupMemberIds } from '../api/views'
import { useCategories, useCurrentUserId, useRefreshCategories, useUsers } from '../catalog/CatalogProvider'
import { DeleteGroupDialog } from '../components/group/DeleteGroupDialog'
import { GroupEditDialog } from '../components/group/GroupEditDialog'
import { LeaveGroupDialog } from '../components/group/LeaveGroupDialog'
import { memberCount } from '../components/group/GroupRows'
import { DesktopListOptions } from '../components/list/DesktopListOptions'
import { ListSkeleton, LoadMoreSkeleton } from '../components/list/ListSkeleton'
import { MobileListOptions } from '../components/list/MobileListOptions'
import { RecipeListView } from '../components/list/RecipeListView'
import { ResultCount } from '../components/list/ResultCount'
import { SearchInput } from '../components/list/SearchInput'
import { PageTitle } from '../components/PageTitle'
import { Page } from '../components/shell/Page'
import { HeaderActions } from '../components/shell/PageHeader'
import { parseNumericId } from '../components/shell/nav'
import { Skeleton } from '../components/Skeleton'
import { EmptyState, ErrorState } from '../components/StateCard'
import { TriggerButton } from '../components/TriggerButton'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { useOffline } from '../hooks/useOffline'
import { useRecipeSearch } from '../hooks/useRecipeSearch'
import { useRequest } from '../hooks/useRequest'
import { buildSearchQuery } from '../list/query'
import { hasDisplayableImages } from '../list/rowData'
import { matchesSearch } from '../list/search'
// The category page's URL-only search/sort/view; the group page wants exactly the same.
import { useCategoryPageState } from '../list/useCategoryPageState'
import { userErrorText } from '../lib/errorMessage'
import { NotFound } from './NotFound'
import { HEADER_HIT } from '../components/shell/headerHit'

const MAX_AVATARS = 8
type DialogKind = 'edit' | 'delete' | 'leave'
const recipeCount = (n: number) => `${n} ${n === 1 ? 'Rezept' : 'Rezepte'}`

function GroupPageSkeleton() {
  return (
    <div data-testid="group-skeleton" className="flex flex-col gap-6">
      <div className="flex items-center gap-4 rounded-lg bg-muted/50 p-5 phone:p-4">
        <Skeleton className="size-14 rounded-lg phone:size-12" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-6 w-[40%] rounded-sm" />
          <Skeleton className="h-3 w-[25%] rounded-sm" />
        </div>
      </div>
      <ListSkeleton detail="compact" count={3} />
    </div>
  )
}

export function GroupPage() {
  const { id: idParam } = useParams()
  const id = parseNumericId(idParam)
  const userId = useCurrentUserId()
  // Edits come back from the dialog; they replace the loaded group without a refetch.
  const [edited, setEdited] = useState<Group | null>(null)
  // Bumped per edit: new members change which recipes are shared with everyone, but not the search query, so the
  // list mounts afresh.
  const [revision, setRevision] = useState(0)
  const { status, data, error, reload } = useRequest(
    () => (id === null ? Promise.resolve(null) : foodly.getGroup(id)),
    [id, userId],
  )
  const group = edited ?? data
  // The recipe count arrives from the list below once every page is loaded (the search has no total yet).
  const [allRecipes, setAllRecipes] = useState<number | null>(null)

  if (status === 'ready' && !group) return <NotFound />
  return (
    <Page className="flex flex-col pb-10 phone:pb-24">
      {status !== 'ready' && <h1 className="sr-only">Gruppe</h1>}
      {status === 'loading' && <GroupPageSkeleton />}
      {status === 'error' && (
        <ErrorState title="Gruppe konnte nicht geladen werden" description={userErrorText(error)} onRetry={reload} />
      )}
      {status === 'ready' && group && (
        <>
          <GroupHead
            group={group}
            me={userId}
            recipes={allRecipes}
            onEdited={(next) => {
              setEdited(next)
              setRevision((n) => n + 1)
            }}
          />
          <GroupRecipes key={revision} group={group} onCount={setAllRecipes} />
        </>
      )}
    </Page>
  )
}

function GroupHead({
  group,
  me,
  recipes,
  onEdited,
}: {
  group: Group
  me: UserId | null
  recipes: number | null
  onEdited: (group: Group) => void
}) {
  const isDesktop = useIsDesktop()
  const navigate = useNavigate()
  // Categories shared with the group go with it.
  const refreshCategories = useRefreshCategories()
  // Editing, deleting and leaving need the server.
  const offline = useOffline()
  const offlineHintId = useId()
  const isOwner = me !== null && group.owner === me
  const isMember = me !== null && !isOwner
  const members = groupMemberIds(group)

  // `key` is new per opening: the dialog starts from the group as it is now.
  const [dialog, setDialog] = useState<{ kind: DialogKind; open: boolean; key: number } | null>(null)
  const openings = useRef(0)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const openDialog = (kind: DialogKind, opener: HTMLButtonElement | null) => {
    returnFocus.current = opener
    setDialog({ kind, open: true, key: ++openings.current })
  }
  const closeDialog = () => setDialog((d) => (d ? { ...d, open: false } : d))
  const restoreFocus = (e: Event) => {
    e.preventDefault()
    returnFocus.current?.focus()
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4 rounded-lg bg-muted/50 p-5 phone:p-4">
        {/* Grey, never a colour: groups aren't categories (design note #480). */}
        <span
          aria-hidden
          className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-card phone:size-12"
        >
          <Users className="size-6 text-muted-foreground" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <PageTitle>{group.name}</PageTitle>
          <p className="text-sm text-muted-foreground tabular-nums">
            {memberCount(members.length)}
            {recipes !== null && ` · ${recipeCount(recipes)}`}
          </p>
          {isOwner && offline && (
            <p id={offlineHintId} className="text-sm text-muted-foreground">
              Bearbeiten und Löschen sind offline nicht möglich.
            </p>
          )}
          {isMember && offline && (
            <p id={offlineHintId} className="text-sm text-muted-foreground">
              Verlassen ist offline nicht möglich.
            </p>
          )}
        </div>
        {isOwner && isDesktop && (
          // aria-disabled offline, not disabled: the closing dialog returns focus here.
          <TriggerButton
            variant="outline"
            size="sm"
            aria-disabled={offline || undefined}
            aria-describedby={offline ? offlineHintId : undefined}
            onClick={(e) => {
              if (!offline) openDialog('edit', e.currentTarget)
            }}
            className="gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          >
            <Pencil aria-hidden className="size-4" />
            Bearbeiten
          </TriggerButton>
        )}
      </div>

      <MemberAvatars ids={members} />

      {isOwner && (
        <HeaderActions>
          {!isDesktop && (
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  variant="ghost"
                  size="icon"
                  aria-label="Bearbeiten"
                  aria-disabled={offline || undefined}
                  aria-describedby={offline ? offlineHintId : undefined}
                  onClick={(e) => {
                    if (!offline) openDialog('edit', e.currentTarget)
                  }}
                  className={cn(HEADER_HIT, 'phone:size-10 aria-disabled:opacity-50')}
                >
                  <Pencil aria-hidden className="size-4" />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Bearbeiten</TooltipContent>
            </Tooltip>
          )}
          {/* Its own button, not an ⋯ with one entry (design.md §3, #520). */}
          <Tooltip>
            <TooltipTrigger asChild>
              <TriggerButton
                variant="ghost"
                size="icon"
                aria-label="Gruppe löschen"
                aria-disabled={offline || undefined}
                aria-describedby={offline ? offlineHintId : undefined}
                onClick={(e) => {
                  if (!offline) openDialog('delete', e.currentTarget)
                }}
                className={cn(
                  HEADER_HIT,
                  'phone:size-10 touch:size-10 hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/10 aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-current',
                )}
              >
                <Trash2 aria-hidden className="size-4" />
              </TriggerButton>
            </TooltipTrigger>
            <TooltipContent>Gruppe löschen</TooltipContent>
          </Tooltip>
        </HeaderActions>
      )}
      {isMember && (
        <HeaderActions>
          {/* A single action, so its own button, not an ⋯ (design.md §3, #520). */}
          <Tooltip>
            <TooltipTrigger asChild>
              <TriggerButton
                variant="ghost"
                size="icon"
                aria-label="Gruppe verlassen"
                aria-disabled={offline || undefined}
                aria-describedby={offline ? offlineHintId : undefined}
                onClick={(e) => {
                  if (!offline) openDialog('leave', e.currentTarget)
                }}
                className={cn(
                  HEADER_HIT,
                  'phone:size-10 touch:size-10 hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/10 aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-current',
                )}
              >
                <LogOut aria-hidden className="size-4" />
              </TriggerButton>
            </TooltipTrigger>
            <TooltipContent>Gruppe verlassen</TooltipContent>
          </Tooltip>
        </HeaderActions>
      )}

      {dialog?.kind === 'edit' && me !== null && (
        <GroupEditDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          group={group}
          me={me}
          onSaved={onEdited}
          onCloseAutoFocus={restoreFocus}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteGroupDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          group={group}
          // replace: Back must not lead to the deleted group's NotFound.
          onDeleted={() => {
            refreshCategories()
            void navigate('/', { replace: true })
          }}
          onCloseAutoFocus={restoreFocus}
        />
      )}
      {dialog?.kind === 'leave' && (
        <LeaveGroupDialog
          key={dialog.key}
          open={dialog.open}
          onClose={closeDialog}
          group={group}
          onLeft={() => {
            toast.success('Gruppe verlassen')
            refreshCategories()
            // replace: Back must not lead to the left group's NotFound.
            void navigate('/groups', { replace: true })
          }}
          onCloseAutoFocus={restoreFocus}
        />
      )}
    </div>
  )
}

function MemberAvatars({ ids }: { ids: UserId[] }) {
  const users = useUsers(ids)
  const shown = ids.slice(0, MAX_AVATARS)
  const rest = ids.length - shown.length
  const nameOf = (id: UserId) => users.find((u) => u.id === id)?.name ?? 'Unbekannte Person'
  return (
    <ul aria-label="Mitglieder" className="flex flex-wrap items-center gap-1.5">
      {shown.map((id) => {
        const user = users.find((u) => u.id === id)
        return (
          <li key={id}>
            <Tooltip>
              <TooltipTrigger asChild>
                {/* Focusable so the tooltip (the name) works without a mouse. */}
                <TriggerButton variant="bare" aria-label={nameOf(id)} className="rounded-full">
                  <Avatar className="size-8">
                    {user?.profilePicture && <AvatarImage src={userImageSrc(user.profilePicture)} alt="" />}
                    <AvatarFallback className="bg-muted text-xs">
                      {user ? user.name.charAt(0).toUpperCase() : '?'}
                    </AvatarFallback>
                  </Avatar>
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>{nameOf(id)}</TooltipContent>
            </Tooltip>
          </li>
        )
      })}
      {rest > 0 && (
        <li>
          <Tooltip>
            <TooltipTrigger asChild>
              <TriggerButton
                variant="bare"
                aria-label={`${rest} weitere: ${ids.slice(MAX_AVATARS).map(nameOf).join(', ')}`}
                className="flex size-8 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground tabular-nums"
              >
                +{rest}
              </TriggerButton>
            </TooltipTrigger>
            <TooltipContent>{ids.slice(MAX_AVATARS).map(nameOf).join(', ')}</TooltipContent>
          </Tooltip>
        </li>
      )}
    </ul>
  )
}

// Mounted once the group is known, so an unknown id sends no search.
function GroupRecipes({ group, onCount }: { group: Group; onCount: (count: number | null) => void }) {
  const { state, set, setSearch } = useCategoryPageState()
  const currentUserId = useCurrentUserId()
  const isDesktop = useIsDesktop()
  const { list: categories } = useCategories()
  const search = useRecipeSearch({ sort: buildSearchQuery(state).sort, filters: { group: group.id } })

  const accessible = search.recipes.filter((r) => canViewRecipe(r, currentUserId))
  const visible = accessible.filter((r) => matchesSearch(r, state.search))
  const searching = state.search.trim() !== ''
  const showImages = hasDisplayableImages(accessible)

  const ready = search.status === 'ready'
  const pending = ready && search.hasMore
  const allLoaded = ready && !search.hasMore
  const loadMoreFailed = ready && search.loadMoreError !== null
  const loadingAnnounced = (ready && search.loadingMore) || (pending && visible.length === 0 && !loadMoreFailed)

  useEffect(() => {
    onCount(allLoaded ? accessible.length : null)
  }, [allLoaded, accessible.length, onCount])

  // Same infinite scroll as the category page.
  const sentinelRef = useRef<HTMLDivElement>(null)
  const { hasMore, loadMore } = search
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !hasMore) return
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) loadMore()
    })
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, loadMore])

  return (
    <>
      <div className="pt-6 pb-3">
        <div className="flex items-center gap-2 phone:gap-3">
          <SearchInput
            value={state.search}
            onChange={setSearch}
            placeholder="Rezept suchen"
            label={`In „${group.name}“ suchen`}
            clearLabel="Suche leeren"
            className="min-w-0 flex-1"
            inputClassName="h-[38px]"
          />
          {isDesktop ? (
            <DesktopListOptions state={state} set={set} showLayout={false} />
          ) : (
            <MobileListOptions state={state} set={set} showLayout={false} />
          )}
        </div>
        <div className="mt-3 text-sm text-muted-foreground">
          <ResultCount count={ready ? visible.length : 0} more={!ready || search.hasMore} />
        </div>
      </div>

      <div className="pt-1">
        {search.status === 'loading' && <ListSkeleton detail={state.detail} count={4} />}

        {search.status === 'error' && (
          <ErrorState
            title="Rezepte konnten nicht geladen werden"
            description={userErrorText(search.error)}
            onRetry={search.reload}
          />
        )}

        {pending && visible.length === 0 && !loadMoreFailed && (
          <ListSkeleton detail={state.detail} count={1} testId="list-pending-skeleton" />
        )}

        {allLoaded && visible.length === 0 && !searching && (
          <EmptyState
            icon={Share2}
            title="Noch keine Rezepte mit dieser Gruppe geteilt"
            description="Teile ein Rezept über „Teilen“ → „Gruppe hinzufügen“."
          />
        )}

        {allLoaded && visible.length === 0 && searching && (
          <EmptyState
            icon={Search}
            title={`Nichts gefunden für „${state.search.trim()}“`}
            description="Prüf die Schreibweise oder such nach etwas anderem."
            action={
              <Button variant="outline" size="sm" onClick={() => setSearch('')}>
                Suche leeren
              </Button>
            }
          />
        )}

        {ready && visible.length > 0 && (
          <RecipeListView
            recipes={visible}
            categories={categories}
            showImages={showImages}
            detail={state.detail}
            grouped={false}
          />
        )}

        <div ref={sentinelRef} aria-hidden className="h-1" />
        {ready && search.loadingMore && visible.length > 0 && (
          <LoadMoreSkeleton detail={state.detail} grouped={false} />
        )}
        {loadMoreFailed && !search.loadingMore && (
          <div className="pt-3">
            <ErrorState
              compact
              title="Weitere Rezepte konnten nicht geladen werden"
              description={userErrorText(search.loadMoreError)}
              onRetry={search.retryLoadMore}
            />
          </div>
        )}
        <p role="status" aria-live="polite" className="sr-only">
          {loadingAnnounced ? 'Weitere Rezepte werden geladen …' : ''}
        </p>
      </div>
    </>
  )
}
