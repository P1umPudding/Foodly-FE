import { Suspense, lazy, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  CalendarPlus,
  ChefHat,
  Clock,
  Copy,
  FileDown,
  ListChecks,
  MonitorSmartphone,
  MoreHorizontal,
  Pencil,
  Pin,
  ShoppingCart,
  Trash2,
  UserMinus,
  Users,
} from 'lucide-react'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  buttonVariants,
  cn,
  toast,
} from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/Tooltip'
import { Skeleton } from '../components/Skeleton'
import { EmptyState } from '../components/StateCard'
import { RecipeLoadError } from '../components/recipe/RecipeLoadError'
import { foodly } from '../api'
import { useRequest } from '../hooks/useRequest'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { useWakeLock } from '../hooks/useWakeLock'
import { useOffline, useOfflineConflicts, useOfflineEnabled } from '../hooks/useOffline'
import { useRecipePin } from '../components/recipe/useRecipePin'
import { canEdit, isOwner } from '../editor/access'
import { useCurrentUserId, useRefreshCategories, useTags, useUsers } from '../catalog/CatalogProvider'
import { TagText } from '../components/TagText'
import { plainTagText } from '../lib/tagTokens'
import { Rating } from '../components/recipe/Rating'
import { TagChips } from '../components/recipe/TagChips'
import { SectionBlock } from '../components/recipe/SectionBlock'
import { NutritionSection } from '../components/recipe/NutritionSection'
import { PortionScaler } from '../components/recipe/PortionScaler'
import { WakeLockToggle } from '../components/WakeLockToggle'
import { CompactToggle } from '../components/CompactToggle'
import { RecipeHero, RecipeImages } from '../components/recipe/RecipeImages'
import { DeleteRecipeDialog } from '../components/recipe/DeleteRecipeDialog'
import { LeaveRecipeDialog } from '../components/recipe/LeaveRecipeDialog'
import { recipeMenuActions } from '../components/recipe/recipeActions'
import { ToggleMenuItem } from '../components/ToggleMenuItem'
import { HeaderActions, HeaderCrumbName } from '../components/shell/PageHeader'
import { Lightbox } from '../components/recipe/Lightbox'
import { TriggerButton } from '../components/TriggerButton'
import { Page } from '../components/shell/Page'
import { RecipeCategoryChips } from '../components/category/RecipeCategoryChips'
import { ShareRecipeButton } from '../components/recipe/ShareRecipeButton'
import { RoleCollabIndicator } from '../components/recipe/RoleCollabIndicator'
import type { Recipe, RecipeMembers, UserId } from '../api/protocol'
import { cookHref, parseSize, withSize } from '../cook/size'
import { formatRecipeTimes, roleOf } from '../api/views'
import { openRecipe, useCheckedIngredients } from '../cook/checkedIngredients'
import { isNative } from '../native/platform'
import { openExternal } from '../native/openExternal'
import { HEADER_HIT } from '../components/shell/headerHit'

// With a photo: image and infos side by side from 1100 px, stacked below (image max. 640 px wide). grid-cols-1 is
// minmax(0, 1fr): an implicit `auto` column would grow to the infos' min-content, and the size row's (a long size
// text that only truncates) is wider than a phone (#719).
const HEAD_GRID = 'grid grid-cols-1 items-start gap-5 min-[1100px]:grid-cols-2 min-[1100px]:gap-8'
const HERO_WIDTH = 'max-w-[640px] min-[1100px]:max-w-none'

// Lazy: they would otherwise push the entry chunk over its limit (vite.config.ts).
const ExportRecipesDialog = lazy(() =>
  import('../components/export/ExportRecipesDialog').then((m) => ({ default: m.ExportRecipesDialog })),
)
// Loaded on first use: it brings the planner's dialog and calendar (#669).
const PlanRecipeDialog = lazy(() =>
  import('../components/recipe/PlanRecipeDialog').then((m) => ({ default: m.PlanRecipeDialog })),
)
const RecipeToListDialog = lazy(() =>
  import('../components/recipe/RecipeToListDialog').then((m) => ({ default: m.RecipeToListDialog })),
)
const MyNote = lazy(() => import('../components/recipe/MyNote').then((m) => ({ default: m.MyNote })))
const RecipeComments = lazy(() =>
  import('../components/recipe/RecipeComments').then((m) => ({ default: m.RecipeComments })),
)

function isUrl(s: string): boolean {
  return /^https?:\/\//i.test(s.trim())
}

export function RecipeDetail() {
  const { id } = useParams()
  const recipeId = Number(id)
  const { status, data: loaded, error, reload } = useRequest(() => foodly.getRecipe(recipeId), [recipeId])
  // The lists a share just saved (#480), or the whole recipe after a handover of the ownership (#553): the head shows
  // them at once, without reloading the recipe. Tied to the loaded object, so the next load (another recipe, a retry)
  // brings its own.
  const [shared, setShared] = useState<{ base: Recipe; members: Partial<Recipe> } | null>(null)
  const recipe = useMemo(
    () => (loaded && shared?.base === loaded ? { ...loaded, ...shared.members } : loaded),
    [loaded, shared],
  )
  // A temp id (offline-created, < 0) whose create the server refused: only those conflict entries carry a tempId (#392).
  // The read loads the queue before it fails, so the entry is known by the time the error shows.
  const conflicts = useOfflineConflicts()
  const createRejected = recipeId < 0 && conflicts.some((c) => c.tempId === recipeId)
  const currentUserId = useCurrentUserId()
  const { byId: tags } = useTags()

  const navigate = useNavigate()
  const refreshCategories = useRefreshCategories()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  // Needs the server too, but says so itself.
  const [exportOpen, setExportOpen] = useState(false)
  const actionsTrigger = useRef<HTMLButtonElement>(null)
  const openingDialog = useRef(false)
  // Leaving the share (#544) and Anlegen of a copy need the server.
  const offline = useOffline()
  const leaveOfflineHintId = useId()
  const copyOfflineHintId = useId()
  const planOfflineHintId = useId()
  const shopOfflineHintId = useId()
  // „Einplanen“ (#669) needs the server too (mealPlan.create).
  const [planOpen, setPlanOpen] = useState(false)
  // Opened from the ⋯ menu, its item is gone when the dialog closes: focus goes back to ⋯ (like Löschen).
  const planFromMenu = useRef(false)
  const onPlan = () => {
    planFromMenu.current = false
    if (!offline) setPlanOpen(true)
  }
  // „Auf Einkaufsliste“ (#826), with the size set here.
  const [shopOpen, setShopOpen] = useState(false)
  const shopFromMenu = useRef(false)
  const shopButton = useRef<HTMLButtonElement>(null)
  // The copy starts as a draft in the editor (#542); nothing is created before its Anlegen.
  const onCopy = () => {
    if (!offline && recipe) void navigate(`/recipes/new?copyOf=${recipe.id}`)
  }

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  // The recipe a rating write resolved to; only applies to the recipe it belongs to.
  const [ratedRecipe, setRatedRecipe] = useState<Recipe | null>(null)

  // Size and ticks are shared with the cook mode: the size lives in the URL (src/cook/size.ts), the ticks in a
  // memory store that only another recipe clears. /recipes/:id keeps this instance across ids, so the rating is reset
  // here.
  const [searchParams, setSearchParams] = useSearchParams()
  const { checkable, checkedIds, setCheckable, toggle: toggleChecked } = useCheckedIngredients(recipeId)
  // Owned here, not by the toggle: on phones the ⋯ menu item switches it, and that item unmounts with the menu.
  const {
    enabled: wakeEnabled,
    supported: wakeSupported,
    setEnabled: setWakeLock,
    toggle: toggleWakeLock,
  } = useWakeLock()
  const isDesktop = useIsDesktop()
  const offlineEnabled = useOfflineEnabled()
  const [pinned, setPinned] = useRecipePin(status === 'ready' ? recipe : null)

  useEffect(() => {
    openRecipe(recipeId)
  }, [recipeId])

  useEffect(() => {
    setRatedRecipe(null)
    // The lock used to end with the toggle's unmount on a recipe switch; keep it that way.
    setWakeLock(false)
  }, [recipeId, setWakeLock])

  // Timer labels are plain text, so tag tokens in the name become the tag's name.
  const plainName = recipe ? plainTagText(recipe.name, tags) : ''
  // All images of the recipe in viewer order: main first, then the gallery. Empty → no hero, no gallery.
  const allImages = recipe ? (recipe.mainImage !== null ? [recipe.mainImage, ...recipe.images] : recipe.images) : []
  const sizeNumber = recipe?.sizeNumber ?? null
  const factor = parseSize(searchParams, sizeNumber)
  // replace: stepping the size must not pile up history entries.
  const setFactor = (next: number) => setSearchParams((p) => withSize(p, next, sizeNumber), { replace: true })

  const editable = recipe ? canEdit(recipe, currentUserId) : false
  const owner = recipe ? isOwner(recipe, currentUserId) : false
  const hasPhoto = allImages.length > 0
  const hasSteps = recipe ? recipe.sections.some((s) => s.steps.length > 0) : false
  const canLeave = recipe !== null && currentUserId !== null && roleOf(recipe, currentUserId) !== 'other'
  const menuActions = recipeMenuActions({ isDesktop, owner, canLeave, offlineEnabled, wakeSupported })

  const onShared = (members: RecipeMembers) => {
    if (!loaded || !recipe || currentUserId === null) return
    setShared({ base: loaded, members })
    // An editor only through a group may have just taken that group out or down to viewer. What is left to them, only
    // the server knows, so the recipe is read again.
    const editorGroupLost = recipe.editorGroups?.some((g) => !members.editorGroups.includes(g))
    const direct = roleOf(recipe, currentUserId)
    if (editorGroupLost && direct !== 'owner' && direct !== 'editor') reload()
  }

  return (
    <Page className="pb-10">
      {status === 'ready' && recipe && (
        <>
          <HeaderCrumbName name={plainName} />
          <HeaderActions>
            {/* On phones every action is an icon-only 40×40 tap target (design.md §7); „Einplanen“ and „Kopie
                erstellen“ sit in the ⋯ menu there, for every role (#542, #669). Order: Teilen · Einplanen · Auf
                Einkaufsliste · Kopie erstellen · Bearbeiten (redesign README, #513, #669, #826). Teilen is there for
                every role (#600); „Link teilen“ sits in its dialog (#653). */}
            <ShareRecipeButton
              recipe={recipe}
              onSaved={onShared}
              onTransferred={(updated) => loaded && setShared({ base: loaded, members: updated })}
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  variant="ghost"
                  size="icon"
                  aria-label="Einplanen"
                  aria-disabled={offline || undefined}
                  aria-describedby={offline ? planOfflineHintId : undefined}
                  onClick={onPlan}
                  className="phone:hidden aria-disabled:opacity-50 aria-disabled:hover:bg-transparent"
                >
                  <CalendarPlus className="h-4 w-4" />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Einplanen</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  ref={shopButton}
                  variant="ghost"
                  size="icon"
                  aria-label="Auf Einkaufsliste"
                  aria-disabled={offline || undefined}
                  aria-describedby={offline ? shopOfflineHintId : undefined}
                  onClick={() => {
                    shopFromMenu.current = false
                    if (!offline) setShopOpen(true)
                  }}
                  className="phone:hidden aria-disabled:opacity-50 aria-disabled:hover:bg-transparent"
                >
                  <ShoppingCart className="h-4 w-4" />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Auf Einkaufsliste</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  variant="ghost"
                  size="icon"
                  aria-label="Kopie erstellen"
                  aria-disabled={offline || undefined}
                  aria-describedby={offline ? copyOfflineHintId : undefined}
                  onClick={onCopy}
                  className="phone:hidden aria-disabled:opacity-50 aria-disabled:hover:bg-transparent"
                >
                  <Copy className="h-4 w-4" />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Kopie erstellen</TooltipContent>
            </Tooltip>
            {editable && (
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* A Link styled via buttonVariants, not <Button asChild>: the postxl Button would drop the
                      tooltip's ref. TriggerButton is a <button>, so it can't stand in for a link. */}
                  <Link
                    to={`/recipes/${recipe.id}/edit`}
                    state={{ fromDetail: true }}
                    aria-label="Bearbeiten"
                    className={cn(
                      // Ghost on phones like the other header icons (#301); desktop keeps the labelled outline.
                      buttonVariants({ variant: isDesktop ? 'outline' : 'ghost', size: 'sm' }),
                      'gap-1.5 phone:size-10',
                      HEADER_HIT,
                    )}
                  >
                    <Pencil className="h-4 w-4" />
                    <span className="phone:hidden">Bearbeiten</span>
                  </Link>
                </TooltipTrigger>
                <TooltipContent>Rezept bearbeiten</TooltipContent>
              </Tooltip>
            )}
            {/* Löschen isn't in the mockup's header; it sits behind ⋯. On phones ⋯ also takes the action row's two toggles
                (#301). One element for both layouts, so an open menu survives a resize across the breakpoint. */}
            {/* A single action is no menu (design.md §3, #520): someone with access only through a group exports. */}
            {menuActions.length === 1 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <TriggerButton
                    ref={actionsTrigger}
                    variant="ghost"
                    size="icon"
                    aria-label="Als Datei exportieren"
                    onClick={() => setExportOpen(true)}
                    className={HEADER_HIT}
                  >
                    <FileDown className="h-4 w-4" />
                  </TriggerButton>
                </TooltipTrigger>
                <TooltipContent>Als Datei exportieren</TooltipContent>
              </Tooltip>
            )}
            {menuActions.length >= 2 && (
              <DropdownMenu modal={false}>
                <Tooltip>
                  {/* Menu trigger outside: postxl's DropdownMenuTrigger doesn't forward refs, so it can't sit under
                      TooltipTrigger asChild. */}
                  <DropdownMenuTrigger asChild>
                    <TooltipTrigger asChild>
                      <TriggerButton
                        ref={actionsTrigger}
                        variant="ghost"
                        size="icon"
                        aria-label="Weitere Aktionen"
                        className={cn(HEADER_HIT, 'phone:size-10')}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </TriggerButton>
                    </TooltipTrigger>
                  </DropdownMenuTrigger>
                  <TooltipContent>Weitere Aktionen</TooltipContent>
                </Tooltip>
                {/* The dialog opened from the menu takes focus itself; only a plain close (Escape) returns it to ⋯. */}
                <DropdownMenuContent
                  align="end"
                  onCloseAutoFocus={(e) => {
                    if (openingDialog.current) e.preventDefault()
                    openingDialog.current = false
                  }}
                >
                  {menuActions.includes('check') && (
                    <ToggleMenuItem
                      checked={checkable}
                      onCheckedChange={setCheckable}
                      icon={<ListChecks className="size-4" />}
                    >
                      Zutaten abhaken
                    </ToggleMenuItem>
                  )}
                  {menuActions.includes('wake') && (
                    <ToggleMenuItem
                      checked={wakeEnabled}
                      onCheckedChange={setWakeLock}
                      icon={<MonitorSmartphone className="size-4" />}
                    >
                      Bildschirm anlassen
                    </ToggleMenuItem>
                  )}
                  {menuActions.includes('plan') && (
                    <DropdownMenuItem
                      className="gap-2 aria-disabled:opacity-50"
                      aria-disabled={offline || undefined}
                      aria-describedby={offline ? planOfflineHintId : undefined}
                      onSelect={() => {
                        if (offline) return
                        openingDialog.current = true
                        planFromMenu.current = true
                        setPlanOpen(true)
                      }}
                    >
                      <CalendarPlus className="size-4" />
                      Einplanen
                    </DropdownMenuItem>
                  )}
                  {menuActions.includes('shop') && (
                    <DropdownMenuItem
                      className="gap-2 aria-disabled:opacity-50"
                      aria-disabled={offline || undefined}
                      aria-describedby={offline ? shopOfflineHintId : undefined}
                      onSelect={() => {
                        if (offline) return
                        openingDialog.current = true
                        shopFromMenu.current = true
                        setShopOpen(true)
                      }}
                    >
                      <ShoppingCart className="size-4" />
                      Auf Einkaufsliste
                    </DropdownMenuItem>
                  )}
                  {menuActions.includes('copy') && (
                    <DropdownMenuItem
                      className="gap-2 aria-disabled:opacity-50"
                      aria-disabled={offline || undefined}
                      aria-describedby={offline ? copyOfflineHintId : undefined}
                      onSelect={onCopy}
                    >
                      <Copy className="size-4" />
                      Kopie erstellen
                    </DropdownMenuItem>
                  )}
                  {menuActions.includes('offline') && (
                    <ToggleMenuItem checked={pinned} onCheckedChange={setPinned} icon={<Pin className="size-4" />}>
                      Offline behalten
                    </ToggleMenuItem>
                  )}
                  <DropdownMenuItem
                    className="gap-2"
                    onSelect={() => {
                      openingDialog.current = true
                      setExportOpen(true)
                    }}
                  >
                    <FileDown className="size-4" />
                    Als Datei exportieren
                  </DropdownMenuItem>
                  {menuActions.includes('leave') && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        // aria-disabled, not disabled: a disabled entry is skipped by the keyboard, so its hint
                        // would never be read.
                        className="gap-2 aria-disabled:opacity-50"
                        aria-disabled={offline || undefined}
                        aria-describedby={offline ? leaveOfflineHintId : undefined}
                        onSelect={() => {
                          if (offline) return
                          openingDialog.current = true
                          setLeaveOpen(true)
                        }}
                      >
                        <UserMinus className="size-4" />
                        Aus meiner Liste entfernen
                      </DropdownMenuItem>
                    </>
                  )}
                  {menuActions.includes('delete') && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        className="gap-2"
                        onSelect={() => {
                          openingDialog.current = true
                          setDeleteOpen(true)
                        }}
                      >
                        <Trash2 className="size-4" />
                        Löschen
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </HeaderActions>
          {offline && (
            <p id={planOfflineHintId} className="mb-4 text-sm text-muted-foreground">
              Einplanen ist offline nicht möglich.
            </p>
          )}
          {offline && (
            <p id={shopOfflineHintId} className="mb-4 text-sm text-muted-foreground">
              Auf die Einkaufsliste setzen ist offline nicht möglich.
            </p>
          )}
          {offline && (
            <p id={copyOfflineHintId} className="mb-4 text-sm text-muted-foreground">
              Kopie erstellen ist offline nicht möglich.
            </p>
          )}
          {planOpen && (
            <Suspense fallback={null}>
              <PlanRecipeDialog
                recipe={recipe}
                onClose={() => setPlanOpen(false)}
                onCloseAutoFocus={(e) => {
                  if (!planFromMenu.current) return
                  e.preventDefault()
                  actionsTrigger.current?.focus()
                }}
              />
            </Suspense>
          )}
          {exportOpen && (
            <Suspense fallback={null}>
              <ExportRecipesDialog
                recipe={recipe}
                onClose={() => setExportOpen(false)}
                onCloseAutoFocus={(e) => {
                  e.preventDefault()
                  actionsTrigger.current?.focus()
                }}
              />
            </Suspense>
          )}
          {shopOpen && (
            <Suspense fallback={null}>
              <RecipeToListDialog
                recipe={recipe}
                factor={factor}
                onClose={() => setShopOpen(false)}
                onCloseAutoFocus={(e) => {
                  e.preventDefault()
                  ;(shopFromMenu.current ? actionsTrigger : shopButton).current?.focus()
                }}
              />
            </Suspense>
          )}
          {offline && menuActions.includes('leave') && (
            <p id={leaveOfflineHintId} className="mb-4 text-sm text-muted-foreground">
              Aus deiner Liste entfernen ist offline nicht möglich.
            </p>
          )}
          {!owner && (
            <LeaveRecipeDialog
              open={leaveOpen}
              onOpenChange={setLeaveOpen}
              onCloseAutoFocus={(e) => {
                e.preventDefault()
                actionsTrigger.current?.focus()
              }}
              recipeId={recipe.id}
              name={plainName}
              owner={recipe.owner}
              sharedGroups={[...(recipe.editorGroups ?? []), ...(recipe.viewerGroups ?? [])]}
              // replace: Back must not lead to a recipe the user no longer has access to.
              onLeft={(stillVisible) => {
                if (stillVisible) {
                  toast.success('Direkte Freigabe entfernt')
                  setLeaveOpen(false)
                  reload()
                  return
                }
                toast.success('Aus deiner Liste entfernt')
                refreshCategories()
                void navigate('/recipes', { replace: true })
              }}
            />
          )}
          {owner && (
            <DeleteRecipeDialog
              open={deleteOpen}
              onOpenChange={setDeleteOpen}
              onCloseAutoFocus={(e) => {
                e.preventDefault()
                actionsTrigger.current?.focus()
              }}
              recipeId={recipe.id}
              name={plainName}
              // replace: Back must not lead to the deleted recipe's "not found" page.
              onDeleted={() => {
                refreshCategories()
                void navigate('/recipes', { replace: true })
              }}
            />
          )}
        </>
      )}

      {status === 'loading' && (
        <div data-testid="detail-skeleton" className={HEAD_GRID}>
          <Skeleton className={cn('aspect-[4/3] w-full rounded-lg', HERO_WIDTH)} />
          <div className="space-y-3">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="mt-5 h-8 w-3/4" />
          </div>
        </div>
      )}

      {status === 'error' && createRejected && (
        <>
          <h1 className="sr-only">Rezept</h1>
          <EmptyState
            title="Dieses Rezept konnte nicht angelegt werden"
            description="Der Server hat das offline angelegte Rezept abgelehnt. Deinen Inhalt findest du im Profil unter „Nicht übernommene Änderungen“."
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/recipes">Zur Liste</Link>
              </Button>
            }
          />
        </>
      )}

      {/* No access is final and gets its own card; "not found" and "server unreachable" share one neutral card with a
          retry, no raw backend message. */}
      {status === 'error' && !createRejected && (
        <>
          {/* The page keeps one h1 (the recipe name once loaded). */}
          <h1 className="sr-only">Rezept</h1>
          <RecipeLoadError
            error={error}
            onRetry={reload}
            extraAction={
              <Button asChild variant="outline" size="sm">
                <Link to="/recipes">Zur Liste</Link>
              </Button>
            }
          />
        </>
      )}

      {status === 'ready' && recipe && (
        <article>
          <header className={hasPhoto ? HEAD_GRID : 'max-w-[720px]'}>
            {hasPhoto && (
              <RecipeHero
                image={allImages[0]}
                alt={recipe.name}
                onOpen={() => setLightboxIndex(0)}
                className={HERO_WIDTH}
              />
            )}
            <div>
              <RecipeCategoryChips key={recipe.id} recipe={recipe} />
              {/* 26 px matches the text-2xl token; the 32 px of the photo-less head, the 650 weight, line height and
                  tracking are spec values without a token. The arbitrary 32 px brings no line height, so without one a
                  two-line title overlapped itself (body's 20 px). */}
              <h1
                // Leading after the size: tailwind-merge drops a line height that precedes a font size.
                className={cn(
                  'mt-2.5 mb-2 font-[650] tracking-[-0.025em] text-foreground',
                  hasPhoto ? 'text-2xl' : 'text-[32px]',
                  'leading-[1.15]',
                )}
              >
                <TagText value={recipe.name} size="lg" />
              </h1>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
                <Rating recipe={ratedRecipe?.id === recipe.id ? ratedRecipe : recipe} onChange={setRatedRecipe} />
                <RecipeTime recipe={recipe} />
                <RecipeOrigin recipe={recipe} me={currentUserId} />
                <RoleCollabIndicator recipe={recipe} />
              </div>

              {recipe.tags.length > 0 && (
                <div className="mt-3">
                  <TagChips tags={recipe.tags} />
                </div>
              )}

              {recipe.notes.length > 0 && (
                <ul className="mt-4 list-disc space-y-1 pl-[18px] text-base text-muted-foreground marker:text-subtle-foreground">
                  {recipe.notes.map((note, i) => (
                    <li key={i}>
                      <TagText value={note} />
                    </li>
                  ))}
                </ul>
              )}

              {/* One row on both layouts. A phone can't fit stepper, size text, both 40 px toggles and „Kochen“ in
                  358 px, so there the toggles live in the header's ⋯ menu instead (#301). */}
              <div className="mt-5 flex flex-wrap items-center gap-3 phone:flex-nowrap">
                <PortionScaler
                  factor={factor}
                  onChange={setFactor}
                  sizeNumber={recipe.sizeNumber}
                  sizeText={recipe.sizeText}
                />
                <div className="flex items-center gap-2 phone:hidden">
                  <CompactToggle
                    pressed={checkable}
                    onClick={() => setCheckable(!checkable)}
                    label="Zutaten abhaken"
                    tooltip="Zutaten beim Kochen abhaken"
                  >
                    <ListChecks className="size-4" />
                  </CompactToggle>
                  <WakeLockToggle enabled={wakeEnabled} supported={wakeSupported} toggle={toggleWakeLock} />
                </div>
                {hasSteps && (
                  <Link
                    to={cookHref(recipe.id, factor, recipe.sizeNumber)}
                    className={cn(buttonVariants(), 'ml-auto shrink-0 gap-1.5 phone:h-10')}
                  >
                    <ChefHat className="size-4" />
                    Kochen
                  </Link>
                )}
              </div>
            </div>
          </header>

          {recipe.sections.map((section, k) => (
            <SectionBlock
              key={section.id}
              section={section}
              showTitle={recipe.sections.length > 1}
              recipeName={plainName}
              stepOffset={recipe.sections.slice(0, k).reduce((n, s) => n + s.steps.length, 0)}
              factor={factor}
              checkable={checkable}
              checkedIds={checkedIds}
              onToggle={toggleChecked}
            />
          ))}

          <NutritionSection recipe={recipe} factor={factor} />

          {currentUserId !== null && (
            <Suspense fallback={null}>
              <MyNote key={recipe.id} recipeId={recipe.id} />
            </Suspense>
          )}

          <RecipeImages images={allImages} onOpen={setLightboxIndex} />

          {recipe.source && (
            <footer className="mt-7 text-sm text-muted-foreground">
              Quelle:{' '}
              {isUrl(recipe.source) ? (
                <a
                  href={recipe.source}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                  onClick={
                    isNative()
                      ? (e) => {
                          e.preventDefault()
                          openExternal(e.currentTarget.href)
                        }
                      : undefined
                  }
                >
                  {recipe.source}
                </a>
              ) : (
                <TagText value={recipe.source} />
              )}
            </footer>
          )}

          {currentUserId !== null && (
            <Suspense fallback={null}>
              <RecipeComments key={recipe.id} recipe={recipe} />
            </Suspense>
          )}

          {lightboxIndex !== null && allImages.length > 0 && (
            <Lightbox
              images={allImages}
              index={lightboxIndex}
              onIndexChange={setLightboxIndex}
              onClose={() => setLightboxIndex(null)}
            />
          )}
        </article>
      )}
    </Page>
  )
}

// Minutes win over the legacy free-text `time`: the editor only maintains the minutes, so `time` is shown only for old
// data without them. The free text may wrap, the minutes stay on one line like in the list.
function RecipeTime({ recipe }: { recipe: Recipe }) {
  const minutes = formatRecipeTimes(recipe.workMinutes, recipe.overallMinutes)
  const text = minutes ? (
    <span className="whitespace-nowrap tabular-nums">{minutes}</span>
  ) : (
    recipe.time && <TagText value={recipe.time} />
  )
  if (!text) return null
  return (
    <span data-testid="recipe-time" className="inline-flex items-center gap-1.5">
      <Clock className="size-4 shrink-0" />
      {text}
    </span>
  )
}

// "von <owner>" on someone else's recipe, "mit <editors>" on my own shared one; nothing otherwise, and nothing
// until at least one name has loaded.
function RecipeOrigin({ recipe, me }: { recipe: Recipe; me: UserId | null }) {
  // Until I'm known (me still loading), my own recipe would read "von <me>", so nothing shows yet.
  const notMine = me !== null && recipe.owner !== me
  const ids = me === null ? [] : notMine ? [recipe.owner] : recipe.editors.filter((id) => id !== me)
  const users = useUsers(ids)
  if (users.length === 0) return null
  return (
    <span className="inline-flex items-center gap-1.5">
      <Users className="size-4 shrink-0" />
      {`${notMine ? 'von' : 'mit'} ${users.map((u) => u.name).join(', ')}`}
    </span>
  )
}
