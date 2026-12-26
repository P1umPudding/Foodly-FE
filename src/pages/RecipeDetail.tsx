import { Suspense, lazy, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  CalendarPlus,
  ChefHat,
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
import { Button, buttonVariants, cn, toast } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/Tooltip'
import { EmptyState } from '../components/StateCard'
import {
  HEAD_GRID,
  HERO_WIDTH,
  RecipeNotes,
  RecipeSkeleton,
  RecipeSource,
  RecipeTime,
  RecipeTitle,
} from '../components/recipe/RecipeParts'
import { RecipeLoadError } from '../components/recipe/RecipeLoadError'
import { foodly } from '../api'
import { useRequest } from '../hooks/useRequest'
import { useIsDesktop } from '../hooks/useIsDesktop'
import { useWakeLock } from '../hooks/useWakeLock'
import { useOffline, useOfflineConflicts, useOfflineEnabled } from '../hooks/useOffline'
import { useRecipePin } from '../components/recipe/useRecipePin'
import { canEdit, isOwner } from '../editor/access'
import { useCurrentUserId, useCategories, useRefreshCategories, useTags, useUsers } from '../catalog/CatalogProvider'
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
import { recipeMenuActions, type RecipeAction } from '../components/recipe/recipeActions'
import { ResponsiveMenu, type MenuItem } from '../components/ResponsiveMenu'
import { HeaderActions, HeaderCrumbName } from '../components/shell/PageHeader'
import { Lightbox } from '../components/recipe/Lightbox'
import { TriggerButton } from '../components/TriggerButton'
import { Page } from '../components/shell/Page'
import { RecipeCategoryChips } from '../components/category/RecipeCategoryChips'
import { ShareRecipeButton } from '../components/recipe/ShareRecipeButton'
import { RoleCollabIndicator } from '../components/recipe/RoleCollabIndicator'
import type { Recipe, RecipeMembers, UserId } from '../api/protocol'
import { cookHref, parseSize, withSize } from '../cook/size'
import { givesAccess, roleOf } from '../api/views'
import { openRecipe, useCheckedIngredients } from '../cook/checkedIngredients'
import { HEADER_HIT } from '../components/shell/headerHit'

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
  const categories = useCategories()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  // Needs the server too, but says so itself.
  const [exportOpen, setExportOpen] = useState(false)
  const actionsTrigger = useRef<HTMLButtonElement>(null)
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
  const direct = recipe !== null && currentUserId !== null && roleOf(recipe, currentUserId) !== 'other'
  const viaCategories = categories.list.filter((c) => givesAccess(c, recipeId))
  const canLeave = direct || viaCategories.length > 0
  const menuActions = recipeMenuActions({ isDesktop, owner, canLeave, offlineEnabled, wakeSupported })

  // A dialog opened from the menu takes the focus itself and gives it back to ⋯. What needs the server stays reachable
  // offline, so its hint is read out.
  const menuItems: Record<RecipeAction, MenuItem> = {
    check: {
      label: 'Zutaten abhaken',
      icon: ListChecks,
      state: 'toggle',
      checked: checkable,
      onSelect: () => setCheckable(!checkable),
    },
    wake: {
      label: 'Bildschirm anlassen',
      icon: MonitorSmartphone,
      state: 'toggle',
      checked: wakeEnabled,
      onSelect: () => setWakeLock(!wakeEnabled),
    },
    plan: {
      label: 'Einplanen',
      icon: CalendarPlus,
      blocked: offline,
      describedBy: offline ? planOfflineHintId : undefined,
      onSelect: () => {
        planFromMenu.current = true
        setPlanOpen(true)
      },
      focus: 'self',
    },
    shop: {
      label: 'Auf Einkaufsliste',
      icon: ShoppingCart,
      blocked: offline,
      describedBy: offline ? shopOfflineHintId : undefined,
      onSelect: () => {
        shopFromMenu.current = true
        setShopOpen(true)
      },
      focus: 'self',
    },
    copy: {
      label: 'Kopie erstellen',
      icon: Copy,
      blocked: offline,
      describedBy: offline ? copyOfflineHintId : undefined,
      onSelect: onCopy,
      focus: 'self',
    },
    offline: {
      label: 'Offline behalten',
      icon: Pin,
      state: 'toggle',
      checked: pinned,
      onSelect: () => setPinned(!pinned),
    },
    export: {
      label: 'Als Datei exportieren',
      icon: FileDown,
      onSelect: () => setExportOpen(true),
      focus: 'self',
    },
    leave: {
      label: 'Aus meiner Liste entfernen',
      icon: UserMinus,
      destructive: true,
      separated: true,
      blocked: offline,
      describedBy: offline ? leaveOfflineHintId : undefined,
      onSelect: () => setLeaveOpen(true),
      focus: 'self',
    },
    delete: {
      label: 'Löschen',
      icon: Trash2,
      destructive: true,
      separated: true,
      onSelect: () => setDeleteOpen(true),
      focus: 'self',
    },
  }

  const reloadAfterShare = useRef(false)
  const onShared = (members: RecipeMembers) => {
    if (!loaded || !recipe || currentUserId === null) return
    setShared({ base: loaded, members })
    // An editor only through a group may have just taken that group out or down to viewer. What is left to them, only
    // the server knows, so the recipe is read again.
    const editorGroupLost = recipe.editorGroups?.some((g) => !members.editorGroups.includes(g))
    const direct = roleOf(recipe, currentUserId)
    if (direct !== 'owner' && direct !== 'editor') {
      if (editorGroupLost) reload()
      // Likewise an editor through a category, who took out the person that put the recipe there. More requests may
      // follow, and reading again takes the dialog away, so only once it is closed.
      else if (viaCategories.length > 0) reloadAfterShare.current = true
    }
    // A category counts a recipe only while the person who put it there has access to it.
    refreshCategories()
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
                every role (#600); „Link zum Rezept“ sits in its dialog (#653). */}
            <ShareRecipeButton
              recipe={recipe}
              onSaved={onShared}
              onClosed={() => {
                if (reloadAfterShare.current) reload()
                reloadAfterShare.current = false
              }}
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
              <ResponsiveMenu
                title={plainName}
                tooltip="Weitere Aktionen"
                trigger={
                  <TriggerButton
                    ref={actionsTrigger}
                    variant="ghost"
                    size="icon"
                    aria-label="Weitere Aktionen"
                    className={cn(HEADER_HIT, 'phone:size-10')}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </TriggerButton>
                }
                items={menuActions.map((action) => menuItems[action])}
              />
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
              direct={direct}
              viaCategories={viaCategories}
              categoriesStatus={categories.status}
              sharedGroups={[...(recipe.editorGroups ?? []), ...(recipe.viewerGroups ?? [])]}
              // replace: Back must not lead to a recipe the user no longer has access to.
              onLeft={(stillVia) => {
                if (stillVia !== null) {
                  toast.success('Direkte Freigabe entfernt', {
                    description: `Du siehst das Rezept weiter über ${stillVia}.`,
                  })
                  setLeaveOpen(false)
                  refreshCategories()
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

      {status === 'loading' && <RecipeSkeleton />}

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
              <RecipeTitle name={recipe.name} hasPhoto={hasPhoto} />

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

              <RecipeNotes notes={recipe.notes} />

              {/* One row on both layouts. A phone can't fit stepper, size text, both 40 px toggles and „Kochen“ in
                  358 px, so there the toggles live in the header's ⋯ menu instead (#301). Only the note goes below. */}
              <div className={cn('mt-5 flex flex-wrap items-center gap-3', !recipe.sizeNote && 'phone:flex-nowrap')}>
                <PortionScaler
                  factor={factor}
                  onChange={setFactor}
                  sizeNumber={recipe.sizeNumber}
                  sizeText={recipe.sizeText}
                  sizeNote={recipe.sizeNote}
                />
                {/* One group, so a note never leaves „Kochen“ alone in the second row. */}
                <div className="flex grow items-center gap-3 phone:contents">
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

          <RecipeSource source={recipe.source} />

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
