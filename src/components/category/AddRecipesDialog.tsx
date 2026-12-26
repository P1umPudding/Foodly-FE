// „Rezepte zu „X“ hinzufügen“ (#899): picks several recipes from everything the user can see, with the recipe list's
// search, filters and sorting, and appends them to the category in one step. A Dialog on the desktop, a tall bottom
// sheet on the phone. Mounted per opening, so it always starts without filters and selection.
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Search, UtensilsCrossed } from 'lucide-react'
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Label,
  cn,
} from '@postxl/ui-components'
import { categoryRecipeErrorText, isCategoryFull } from '../../api/categoryErrors'
import { ApiError } from '../../api/http'
import { useCategoryActions } from '../../catalog/useCategoryActions'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { useSlideOut } from '../../hooks/useSlideOut'
import { errorMessage, userErrorText } from '../../lib/errorMessage'
import { isFacetActive, isFilterActive } from '../../list/state'
import { useListResults } from '../../list/useListResults'
import { useLocalListState } from '../../list/useLocalListState'
import type { Recipe, RecipeId, UserCategory } from '../../api/protocol'
import { BottomSheet, BottomSheetRoot } from '../BottomSheet'
import { tellIfOnlyForYou } from './onlyForYou'
import { CategoryAudience, hasAudience } from './CategoryAudience'
import { NewRecipeMenu } from '../NewRecipeMenu'
import { ROW_DIVIDER } from '../rowDivider'
import { Skeleton } from '../Skeleton'
import { EmptyState, ErrorState } from '../StateCard'
import { TagText } from '../TagText'
import { TriggerButton } from '../TriggerButton'
import { FilterBar } from '../list/FilterBar'
import { MobileListOptions } from '../list/MobileListOptions'
import { ResetLinkButton } from '../list/ResetLinkButton'
import { ResultCount } from '../list/ResultCount'
import { SearchInput } from '../list/SearchInput'
import { SortMenu } from '../list/SortMenu'

const DESCRIPTION = 'Rezepte suchen, auswählen und zusammen in die Kategorie aufnehmen'

// One after another: offline each write rewrites the stored category. A 422 is about that one recipe unless
// the category is full; everything else would hit the rest too.
async function addAll(ids: RecipeId[], add: (id: RecipeId) => Promise<UserCategory>) {
  let saved: UserCategory | null = null
  const refused: RecipeId[] = []
  const reasons = new Set<string>()
  for (const [i, id] of ids.entries()) {
    try {
      saved = await add(id)
    } catch (e) {
      refused.push(id)
      reasons.add(categoryRecipeErrorText(e, true) ?? errorMessage(e, 'Hinzufügen fehlgeschlagen'))
      if (!(e instanceof ApiError && e.status === 422) || isCategoryFull(e)) {
        refused.push(...ids.slice(i + 1))
        break
      }
    }
  }
  return { saved, refused, reason: [...reasons].join(' ') }
}

export function AddRecipesDialog({
  category,
  onClose,
  onAdded,
  onCloseAutoFocus,
}: {
  category: UserCategory
  onClose: () => void
  // Something got into the category. The dialog closes itself once everything did.
  onAdded: () => void
  onCloseAutoFocus: (e: Event) => void
}) {
  const isDesktop = useIsDesktop()
  // Not the search on phones and tablets: the keyboard would cover the list (#639).
  const focusSearch = !useCoarsePointer() && isDesktop
  const { addRecipe } = useCategoryActions()
  // Up here, so it survives the switch between Dialog and sheet (a turned phone).
  const list = useLocalListState()
  const [picked, setPicked] = useState<ReadonlySet<RecipeId>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const contained = new Set(category.recipes)
  // One that got into the category meanwhile (another tab) is no longer to be added.
  const ids = [...picked].filter((id) => !contained.has(id))

  const toggle = (id: RecipeId) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const add = async () => {
    if (saving || ids.length === 0) return
    setSaving(true)
    setError(null)
    const { saved, refused, reason } = await addAll(ids, (id) => addRecipe(category.id, id))
    if (saved) {
      onAdded()
      tellIfOnlyForYou(saved, ids)
    }
    if (refused.length > 0) {
      setPicked(new Set(refused))
      setError(ids.length === 1 ? reason : `${refused.length} von ${ids.length} Rezepten nicht hinzugefügt: ${reason}`)
      setSaving(false)
      return
    }
    onClose()
  }

  const { leaving, leave } = useSlideOut()
  // Closing mid-request would leave the save running behind a closed dialog.
  const onOpenChange = (next: boolean) => {
    if (!next && !saving) leave(onClose)
  }

  const onOpenAutoFocus = (e: Event) => {
    e.preventDefault()
    if (focusSearch) searchRef.current?.focus()
    else if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus()
  }

  const title = `Rezepte zu „${category.name}“ hinzufügen`
  const body = (
    <>
      <RecipeChoice
        contained={contained}
        picked={picked}
        pickedCount={ids.length}
        list={list}
        onToggle={toggle}
        disabled={saving}
        searchRef={searchRef}
        isDesktop={isDesktop}
        focusSearch={focusSearch}
      />
      <div className="flex shrink-0 flex-col gap-3 border-t border-divider pt-3 phone:px-4 phone:pb-3">
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {hasAudience(category) && (
          <p className="text-sm text-muted-foreground">
            <CategoryAudience category={category} />
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => leave(onClose)}
            className="touch:h-10"
          >
            Abbrechen
          </Button>
          {/* aria-disabled while saving, not disabled: the button keeps the focus for a retry. */}
          <Button
            type="button"
            disabled={ids.length === 0}
            aria-disabled={saving || undefined}
            onClick={() => void add()}
            className="tabular-nums touch:h-10 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            {ids.length === 0 ? 'Rezepte' : ids.length === 1 ? '1 Rezept' : `${ids.length} Rezepte`} hinzufügen
          </Button>
        </div>
      </div>
    </>
  )

  if (isDesktop) {
    return (
      <Dialog open onOpenChange={onOpenChange}>
        {/* No built-in ✕: it carries a native title tooltip; „Abbrechen“ and Escape close the dialog. */}
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          className="flex h-[min(calc(100dvh_-_2rem),760px)] flex-col gap-4 sm:max-w-2xl"
        >
          <DialogHeader>
            <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
            <DialogDescription className="sr-only">{DESCRIPTION}</DialogDescription>
          </DialogHeader>
          {body}
        </DialogContent>
      </Dialog>
    )
  }
  return (
    // With recipes ticked only the grip drags it: a flick back to the top of the list must not lose them.
    <BottomSheetRoot open={!leaving} onOpenChange={onOpenChange} handleOnly={ids.length > 0}>
      <BottomSheet
        title={title}
        description={DESCRIPTION}
        scroll={false}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
        // Nearly the whole screen, unlike the usual 80 %; like there never more than the keyboard leaves free.
        className="h-[min(94dvh,calc(var(--vv-height,100dvh)_-_2rem))] max-h-none outline-none"
      >
        {body}
      </BottomSheet>
    </BottomSheetRoot>
  )
}

function RecipeChoice({
  contained,
  picked,
  pickedCount,
  list,
  onToggle,
  disabled,
  searchRef,
  isDesktop,
  focusSearch,
}: {
  contained: ReadonlySet<RecipeId>
  picked: ReadonlySet<RecipeId>
  pickedCount: number
  list: ReturnType<typeof useLocalListState>
  onToggle: (id: RecipeId) => void
  disabled: boolean
  searchRef: RefObject<HTMLInputElement>
  isDesktop: boolean
  focusSearch: boolean
}) {
  const { state, set, clear } = list
  const { search, visible, awaitingCategories, categoryState, filterBar } = useListResults(state)
  const { hasMore, loadMore, loadMoreError } = search
  const ready = search.status === 'ready' && !awaitingCategories
  const pending = ready && hasMore && visible.length === 0 && loadMoreError === null
  const facetActive = isFacetActive(categoryState)

  // Like the list: a page that adds no visible row leaves the sentinel in view, so the next one loads by itself.
  const listRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !hasMore || awaitingCategories) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore()
      },
      { root: listRef.current },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, loadMore, awaitingCategories])

  const reset = () => {
    clear()
    // The button goes with the filters; the focus must not fall out of the dialog.
    if (focusSearch) searchRef.current?.focus()
    else listRef.current?.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 phone:px-4 phone:pt-1.5">
      <div className="flex shrink-0 items-center gap-2">
        <SearchInput
          value={state.search}
          onChange={(value) => set({ search: value })}
          placeholder="Rezept suchen"
          label="Rezepte suchen"
          clearLabel="Suche leeren"
          className="min-w-0 flex-1"
          inputClassName="h-[38px]"
          inputRef={searchRef}
        />
        {isDesktop ? (
          <SortMenu state={state} set={set} />
        ) : (
          <MobileListOptions state={state} set={set} showView={false} />
        )}
      </div>
      <div className="shrink-0">
        <FilterBar state={categoryState} set={set} {...filterBar} modal />
      </div>
      <div className="flex min-h-[26px] shrink-0 items-center gap-2.5 text-sm text-muted-foreground">
        <ResultCount count={ready ? visible.length : 0} more={!ready || hasMore} />
        {facetActive && (
          <ResetLinkButton
            onClick={reset}
            className="relative touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-[7px]"
          >
            Alle Filter zurücksetzen
          </ResetLinkButton>
        )}
        {/* Also counts the picked recipes the filters hide. */}
        <p role="status" className="ml-auto tabular-nums">
          {pickedCount > 0 && `${pickedCount} ausgewählt`}
        </p>
      </div>

      <div
        ref={listRef}
        role="group"
        aria-label="Rezepte"
        aria-busy={!ready || search.loadingMore}
        tabIndex={-1}
        className="min-h-0 flex-1 overflow-y-auto outline-none"
      >
        {(search.status === 'loading' || (search.status === 'ready' && awaitingCategories)) && (
          <RowsSkeleton rows={6} />
        )}
        {pending && <RowsSkeleton rows={1} />}
        {search.status === 'error' && (
          <ErrorState
            title="Rezepte konnten nicht geladen werden"
            description={userErrorText(search.error)}
            onRetry={search.reload}
          />
        )}
        {ready &&
          !hasMore &&
          visible.length === 0 &&
          (isFilterActive(categoryState) ? (
            <EmptyState
              icon={Search}
              title="Nichts gefunden"
              description="Lockere die Filter oder such nach etwas anderem."
              action={
                <Button variant="outline" size="sm" onClick={reset}>
                  Filter zurücksetzen
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={UtensilsCrossed}
              title="Noch keine Rezepte"
              description="Leg dein erstes Rezept an."
              action={
                <NewRecipeMenu
                  trigger={
                    <TriggerButton variant="outline" size="sm">
                      Neues Rezept
                    </TriggerButton>
                  }
                />
              }
            />
          ))}
        {ready && visible.length > 0 && (
          <ul className="flex flex-col">
            {visible.map((r) => (
              <RecipeRow
                key={r.id}
                recipe={r}
                contained={contained.has(r.id)}
                checked={picked.has(r.id)}
                disabled={disabled}
                onToggle={() => onToggle(r.id)}
              />
            ))}
          </ul>
        )}
        <div ref={sentinelRef} aria-hidden className="h-1" />
        {ready && search.loadingMore && visible.length > 0 && <RowsSkeleton rows={1} />}
        {ready && loadMoreError && !search.loadingMore && (
          <ErrorState
            compact
            title="Weitere Rezepte konnten nicht geladen werden"
            description={userErrorText(loadMoreError)}
            onRetry={search.retryLoadMore}
          />
        )}
      </div>
    </div>
  )
}

function RecipeRow({
  recipe,
  contained,
  checked,
  disabled,
  onToggle,
}: {
  recipe: Recipe
  contained: boolean
  checked: boolean
  disabled: boolean
  onToggle: () => void
}) {
  const id = useId()
  return (
    <li className={cn(ROW_DIVIDER, 'flex items-center gap-3 rounded-md px-2', !contained && 'hover:bg-hover')}>
      <Checkbox
        id={id}
        checked={contained || checked}
        onChange={onToggle}
        disabled={contained || disabled}
        checkIcon="check"
        aria-describedby={contained ? `${id}-note` : undefined}
        className="relative z-10 shrink-0 gap-0"
      />
      {/* after: spreads the label over the row. */}
      <Label
        htmlFor={id}
        className={cn(
          'static flex min-h-10 min-w-0 flex-1 flex-col items-start justify-center gap-0 py-1.5 text-base leading-snug font-normal after:absolute after:inset-0 touch:min-h-11',
          contained ? 'cursor-default text-muted-foreground' : 'cursor-pointer',
        )}
      >
        <span className="wrap-anywhere">
          <TagText value={recipe.name} />
        </span>
      </Label>
      {contained && (
        <span id={`${id}-note`} className="shrink-0 text-xs text-muted-foreground">
          Schon in der Kategorie
        </span>
      )}
    </li>
  )
}

function RowsSkeleton({ rows }: { rows: number }) {
  return (
    <div data-testid="add-recipes-skeleton" className="flex flex-col gap-4 px-2 py-3">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-4 w-3/4" />
      ))}
    </div>
  )
}
