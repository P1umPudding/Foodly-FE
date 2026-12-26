// One category: its tinted head and the recipes in it, with the list's search, sort and view but no filters or layout.
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Link, useLocation, useNavigate, useNavigationType, useParams } from 'react-router'
import { Button, buttonVariants, cn, toast } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/Tooltip'
import { EyeOff, FolderOpen, LogOut, Pencil, Plus, Search, Settings, Share2 } from 'lucide-react'
import { useCategories, useCurrentUserId } from '../catalog/CatalogProvider'
import { AddRecipesDialog } from '../components/category/AddRecipesDialog'
import { CategoryEditDialog } from '../components/category/CategoryEditDialog'
import { CategoryMark } from '../components/category/CategoryMark'
import { LeaveCategoryDialog } from '../components/category/LeaveCategoryDialog'
import { ShareCategoryDialog } from '../components/category/ShareCategoryDialog'
import { CategoryStanding } from '../components/category/CategoryStanding'
import { CategoryPageSkeleton } from '../components/category/CategoryPageSkeleton'
import { ListSkeleton, LoadMoreSkeleton } from '../components/list/ListSkeleton'
import { DesktopListOptions } from '../components/list/DesktopListOptions'
import { MobileListOptions } from '../components/list/MobileListOptions'
import { RecipeListView } from '../components/list/RecipeListView'
import { ResultCount } from '../components/list/ResultCount'
import { SearchInput } from '../components/list/SearchInput'
import { EmptyState, ErrorState } from '../components/StateCard'
import { PrivateMark } from '../components/recipe/PrivateMark'
import { NOT_SHAREABLE_TEXT } from '../api/categoryErrors'
import { PageTitle } from '../components/PageTitle'
import { Page } from '../components/shell/Page'
import { HeaderActions } from '../components/shell/PageHeader'
import { TriggerButton } from '../components/TriggerButton'
import { isShellNavState, parseCategoryId } from '../components/shell/nav'
import { categoryColorVars } from '../lib/categoryColor'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { useOffline } from '../hooks/useOffline'
import { useRecipeSearch } from '../hooks/useRecipeSearch'
import { canAddTo, canViewRecipe, isOwnCategory } from '../api/views'
import { buildSearchQuery } from '../list/query'
import { hasDisplayableImages } from '../list/rowData'
import { matchesSearch } from '../list/search'
import { useCategoryPageState } from '../list/useCategoryPageState'
import type { UserCategory } from '../api/protocol'
import { userErrorText } from '../lib/errorMessage'
import { HEADER_HIT } from '../components/shell/headerHit'

const recipeCount = (n: number) => `${n} ${n === 1 ? 'Rezept' : 'Rezepte'}`

export function CategoryPage() {
  const { id: idParam } = useParams()
  const id = parseCategoryId(idParam)
  const catalog = useCategories()
  const category = id === null ? undefined : catalog.list.find((c) => c.id === id)

  // The window is the scroll container: opening a category (keyed by id in App.tsx, so a fresh mount) starts at the
  // top. The second effect is for a sidebar click on the category already open, which doesn't remount.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [])
  const { key: locationKey, state: locationState } = useLocation()
  const navigationType = useNavigationType()
  const fromShellNav = isShellNavState(locationState) && navigationType !== 'POP'
  useEffect(() => {
    if (fromShellNav) window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [locationKey, fromShellNav])

  return (
    // On phones the extra bottom room lets the last card scroll past the fixed "+" button (as on /recipes, #74).
    <Page className="pb-10 phone:pb-24">
      {/* Every state has the page's one h1; until the category is known it can only be generic. */}
      {catalog.status !== 'ready' && <h1 className="sr-only">Kategorie</h1>}
      {catalog.status === 'loading' && <CategoryPageSkeleton headTestId="category-head-skeleton" />}

      {catalog.status === 'error' && (
        <ErrorState
          title="Kategorien konnten nicht geladen werden"
          description={userErrorText(catalog.error)}
          onRetry={catalog.retry}
        />
      )}

      {/* Also when the catalog drops the category while the page is open (deleted through it). */}
      {catalog.status === 'ready' && !category && (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <h1 className="font-display text-2xl">Kategorie nicht gefunden</h1>
          <Button asChild variant="outline" size="sm" className="touch:h-10">
            <Link to="/recipes">Zu den Rezepten</Link>
          </Button>
        </div>
      )}

      {catalog.status === 'ready' && category && <CategoryContent category={category} allCategories={catalog.list} />}
    </Page>
  )
}

// Holds the dialog that adds recipes (#899): the head and the empty state both open it.
function CategoryContent({ category, allCategories }: { category: UserCategory; allCategories: UserCategory[] }) {
  const [adding, setAdding] = useState(false)
  // The search below doesn't follow the category: after adding, or after someone and their recipes left, it starts over.
  const [additions, setAdditions] = useState(0)
  const opener = useRef<HTMLButtonElement | null>(null)
  const headButton = useRef<HTMLButtonElement>(null)
  const openAdd = (from: HTMLButtonElement) => {
    opener.current = from
    setAdding(true)
  }
  return (
    <>
      <CategoryHead
        category={category}
        onAdd={openAdd}
        addRef={headButton}
        onShared={() => setAdditions((n) => n + 1)}
      />
      <CategoryRecipes key={additions} category={category} allCategories={allCategories} onAdd={openAdd} />
      {adding && (
        <AddRecipesDialog
          category={category}
          onClose={() => setAdding(false)}
          onAdded={() => setAdditions((n) => n + 1)}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            // The empty state's button is gone once something was added.
            const target = opener.current?.isConnected ? opener.current : headButton.current
            target?.focus()
          }}
        />
      )}
    </>
  )
}

function CategoryHead({
  category,
  onAdd,
  addRef,
  onShared,
}: {
  category: UserCategory
  onAdd: (opener: HTMLButtonElement) => void
  addRef: RefObject<HTMLButtonElement>
  onShared: () => void
}) {
  const isDesktop = useIsDesktop()
  const navigate = useNavigate()
  // Nobody but the owner changes the category; editors put recipes into it, too.
  const own = isOwnCategory(category)
  const canAdd = canAddTo(category)
  // Editing and leaving needs the server (docs/architecture.md §1).
  const offline = useOffline()
  const offlineHintId = useId()
  // `key` is new per opening: the dialog starts from scratch every time, even when reopened mid-animation.
  const [dialog, setDialog] = useState<{ open: boolean; key: number } | null>(null)
  const openings = useRef(0)
  const [sharing, setSharing] = useState<{ open: boolean; key: number } | null>(null)
  const shareRef = useRef<HTMLButtonElement>(null)
  const leaveRef = useRef<HTMLButtonElement>(null)
  // The head's „geteilt mit …“ asks anew after a change here.
  const [shares, setShares] = useState(0)
  const openShare = () => {
    if (!offline) setSharing({ open: true, key: ++openings.current })
  }
  // Where focus goes once the dialog closes: the button or the header pencil that opened it.
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const openDialog = (opener: HTMLButtonElement | null) => {
    returnFocus.current = opener
    setDialog({ open: true, key: ++openings.current })
  }

  return (
    <div {...categoryColorVars(category)} className="flex items-center gap-4 rounded-lg bg-cat-soft p-5 phone:p-4">
      {/* The mark's own soft fill would vanish on the tinted head: it sits on the card surface, in both themes. The 24 px
          initial (mockup) has no step in the text scale. */}
      <CategoryMark
        category={category}
        size="xl"
        className="size-14 rounded-lg bg-card text-[24px]/none font-bold phone:size-12"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <PageTitle className="text-cat-ink">{category.name}</PageTitle>
        {/* Faded only in dark mode: in light, opacity .75 drops this small text below AA (design.md). */}
        <p className="text-sm text-cat-ink tabular-nums dark:opacity-75">
          {recipeCount(category.recipes.length)} · <CategoryStanding key={shares} category={category} />
        </p>
        {offline && (
          <p id={offlineHintId} className="text-sm text-cat-ink dark:opacity-75">
            {own ? 'Bearbeiten und Teilen' : 'Verlassen'} ist offline nicht möglich.
          </p>
        )}
      </div>
      {canAdd && isDesktop && (
        // Not blocked offline: the assignment waits for the upload, like the one on the recipe.
        <TriggerButton
          ref={addRef}
          variant="outline"
          size="sm"
          onClick={(e) => onAdd(e.currentTarget)}
          className="gap-1.5 touch:h-10"
        >
          <Plus aria-hidden className="size-4" />
          Rezepte hinzufügen
        </TriggerButton>
      )}
      {own && isDesktop && (
        <TriggerButton
          ref={shareRef}
          variant="outline"
          size="sm"
          aria-disabled={offline || undefined}
          aria-describedby={offline ? offlineHintId : undefined}
          onClick={openShare}
          className="gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          <Share2 aria-hidden className="size-4" />
          Teilen
        </TriggerButton>
      )}
      {own && isDesktop && (
        // aria-disabled offline, not disabled: the closing dialog returns focus here.
        <TriggerButton
          variant="outline"
          size="sm"
          aria-disabled={offline || undefined}
          aria-describedby={offline ? offlineHintId : undefined}
          onClick={(e) => {
            if (!offline) openDialog(e.currentTarget)
          }}
          className="gap-1.5 touch:h-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          <Pencil aria-hidden className="size-4" />
          Bearbeiten
        </TriggerButton>
      )}
      {(!isDesktop || !own) && (
        <HeaderActions>
          {canAdd && !isDesktop && (
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  ref={addRef}
                  variant="ghost"
                  size="icon"
                  aria-label="Rezepte hinzufügen"
                  onClick={(e) => onAdd(e.currentTarget)}
                  className={cn(HEADER_HIT, 'phone:size-10 touch:size-10')}
                >
                  <Plus aria-hidden className="size-4" />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Rezepte hinzufügen</TooltipContent>
            </Tooltip>
          )}
          {own && !isDesktop && (
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  ref={shareRef}
                  variant="ghost"
                  size="icon"
                  aria-label="Kategorie teilen"
                  aria-disabled={offline || undefined}
                  aria-describedby={offline ? offlineHintId : undefined}
                  onClick={openShare}
                  className={cn(
                    HEADER_HIT,
                    'phone:size-10 touch:size-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
                  )}
                >
                  <Share2 aria-hidden className="size-4" />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Kategorie teilen</TooltipContent>
            </Tooltip>
          )}
          {/* No sidebar here, so this is the way to the category management (#654). A Link styled via
              buttonVariants, not <Button asChild>: the postxl Button would drop the tooltip's ref. Plain navigation,
              so it stays enabled offline. */}
          {!isDesktop && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  to="/categories"
                  aria-label="Kategorien verwalten"
                  className={cn(
                    buttonVariants({ variant: 'ghost', size: 'icon' }),
                    HEADER_HIT,
                    'phone:size-10 touch:size-10',
                  )}
                >
                  <Settings aria-hidden className="size-4" />
                </Link>
              </TooltipTrigger>
              <TooltipContent>Kategorien verwalten</TooltipContent>
            </Tooltip>
          )}
          {/* aria-disabled offline, not disabled: the closing dialog returns focus here. */}
          {own ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  variant="ghost"
                  size="icon"
                  aria-label="Kategorie bearbeiten"
                  aria-disabled={offline || undefined}
                  aria-describedby={offline ? offlineHintId : undefined}
                  onClick={(e) => {
                    if (!offline) openDialog(e.currentTarget)
                  }}
                  className={cn(
                    HEADER_HIT,
                    'phone:size-10 touch:size-10 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
                  )}
                >
                  <Pencil aria-hidden className="size-4" />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Kategorie bearbeiten</TooltipContent>
            </Tooltip>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  ref={leaveRef}
                  variant="ghost"
                  size="icon"
                  aria-label="Kategorie verlassen"
                  aria-disabled={offline || undefined}
                  aria-describedby={offline ? offlineHintId : undefined}
                  onClick={(e) => {
                    if (!offline) openDialog(e.currentTarget)
                  }}
                  className={cn(
                    HEADER_HIT,
                    'phone:size-10 touch:size-10 hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/10 aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-current',
                  )}
                >
                  <LogOut aria-hidden className="size-4" />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Kategorie verlassen</TooltipContent>
            </Tooltip>
          )}
        </HeaderActions>
      )}
      {sharing && (
        <ShareCategoryDialog
          key={sharing.key}
          open={sharing.open}
          onClose={() => setSharing((d) => (d ? { ...d, open: false } : d))}
          category={category}
          onSaved={() => {
            setShares((n) => n + 1)
            onShared()
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            // After a handover „Teilen“ is gone, „verlassen“ stands in its place.
            ;(shareRef.current ?? leaveRef.current)?.focus()
          }}
        />
      )}
      {dialog && !own && (
        <LeaveCategoryDialog
          key={dialog.key}
          open={dialog.open}
          onClose={() => setDialog((d) => (d ? { ...d, open: false } : d))}
          category={category}
          onLeft={(stays) => {
            if (stays) {
              setDialog((d) => (d ? { ...d, open: false } : d))
              return
            }
            toast.success('Kategorie verlassen')
            // replace: Back must not lead to the left category's „nicht gefunden“.
            void navigate('/categories', { replace: true })
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            returnFocus.current?.focus()
          }}
        />
      )}
      {dialog && own && (
        <CategoryEditDialog
          key={dialog.key}
          open={dialog.open}
          onClose={() => setDialog((d) => (d ? { ...d, open: false } : d))}
          category={category}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            returnFocus.current?.focus()
          }}
        />
      )}
    </div>
  )
}

// Mounted once the category is known, so an unknown id sends no search.
function CategoryRecipes({
  category,
  allCategories,
  onAdd,
}: {
  category: UserCategory
  allCategories: UserCategory[]
  onAdd: (opener: HTMLButtonElement) => void
}) {
  const { state, set, setSearch } = useCategoryPageState()
  const currentUserId = useCurrentUserId()
  const isDesktop = useIsDesktop()
  const search = useRecipeSearch({ sort: buildSearchQuery(state).sort, filters: { categories: [category.id] } })

  // The text search runs on the loaded pages, as in the list: typing doesn't refetch.
  const accessible = search.recipes.filter((r) => canViewRecipe(r, currentUserId))
  const visible = accessible.filter((r) => matchesSearch(r, state.search))
  const searching = state.search.trim() !== ''
  const showImages = hasDisplayableImages(accessible)
  // In a category nobody else sees, saying so per recipe would only confuse.
  const privateIds = new Set(category.shared || category.hasPublicLink ? category.privateRecipes : [])
  const anyPrivate = visible.some((r) => privateIds.has(r.id))

  const ready = search.status === 'ready'
  const pending = ready && search.hasMore
  const allLoaded = ready && !search.hasMore
  const loadMoreFailed = ready && search.loadMoreError !== null
  const loadingAnnounced = (ready && search.loadingMore) || (pending && visible.length === 0 && !loadMoreFailed)

  // Same infinite scroll as the list: a page that adds no visible row leaves the sentinel in view, so the next one
  // loads by itself; after a failed page loadMore is a no-op until the retry.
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
            label={`In „${category.name}“ suchen`}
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
        {ready && anyPrivate && (
          <p className="mt-2 text-sm text-muted-foreground">
            <PrivateMark className="align-[-2px] text-sm" />: {NOT_SHAREABLE_TEXT}
          </p>
        )}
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

        {/* The head counts every recipe in the category; one the user may no longer view is not "nothing in it". */}
        {allLoaded &&
          visible.length === 0 &&
          !searching &&
          (category.recipes.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title={`Noch nichts in „${category.name}“`}
              action={
                canAddTo(category) && (
                  <TriggerButton variant="outline" size="sm" onClick={(e) => onAdd(e.currentTarget)}>
                    Rezepte hinzufügen
                  </TriggerButton>
                )
              }
            />
          ) : (
            <EmptyState
              icon={EyeOff}
              title="Keine Rezepte, die du sehen kannst"
              action={
                <Button asChild variant="outline" size="sm">
                  <Link to="/recipes">Zu den Rezepten</Link>
                </Button>
              }
            />
          ))}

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
            categories={allCategories}
            showImages={showImages}
            detail={state.detail}
            grouped={false}
            exceptCategoryId={category.id}
            privateIds={privateIds}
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
