// The recipe of a new plan entry (#667): a search field over a scrolling list. The list comes from useRecipeSearch
// (with a group chosen: only the recipes every member sees, `filters.group`); the name search runs in the browser over
// the loaded recipes (matchesSearch) and the list loads more as it scrolls, like the group page.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { cn } from '@postxl/ui-components'
import { Check } from 'lucide-react'
import type { GroupId, Recipe } from '../../api/protocol'
import { canViewRecipe } from '../../api/views'
import { useCurrentUserId } from '../../catalog/CatalogProvider'
import { useRecipeSearch } from '../../hooks/useRecipeSearch'
import { userErrorText } from '../../lib/errorMessage'
import { matchesSearch } from '../../list/search'
import { SearchInput } from '../list/SearchInput'
import { Skeleton } from '../Skeleton'
import { ErrorState } from '../StateCard'
import { TagText } from '../TagText'
import { TriggerButton } from '../TriggerButton'

export function RecipePicker({
  group,
  value,
  onChange,
  searchRef,
}: {
  group: GroupId | undefined
  value: Recipe | null
  onChange: (recipe: Recipe) => void
  searchRef: RefObject<HTMLInputElement>
}) {
  const [query, setQuery] = useState('')
  const currentUserId = useCurrentUserId()
  const search = useRecipeSearch({
    sort: { field: 'name', order: 'asc' },
    ...(group === undefined ? {} : { filters: { group } }),
  })
  const visible = search.recipes.filter((r) => canViewRecipe(r, currentUserId) && matchesSearch(r, query))
  const ready = search.status === 'ready'

  const listRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const { hasMore, loadMore, loadMoreError } = search
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !hasMore || loadMoreError) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore()
      },
      { root: listRef.current },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, loadMore, loadMoreError])

  return (
    <div
      className="flex min-h-0 flex-col gap-2"
      // Enter in the search must not submit the form with a recipe chosen earlier.
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault()
      }}
    >
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="Rezept suchen"
        label="Rezept suchen"
        clearLabel="Suche leeren"
        inputRef={searchRef}
      />
      <div
        ref={listRef}
        role="group"
        aria-label="Rezepte"
        aria-busy={!ready || search.loadingMore}
        className="max-h-60 min-h-24 overflow-y-auto rounded-md border border-divider"
      >
        {search.status === 'loading' && <PickerSkeleton />}
        {search.status === 'error' && (
          <ErrorState
            compact
            title="Rezepte konnten nicht geladen werden"
            description={userErrorText(search.error)}
            onRetry={search.reload}
          />
        )}
        {ready && visible.length === 0 && !hasMore && (
          <p className="p-3 text-sm text-muted-foreground">
            {query.trim() ? `Nichts gefunden für „${query.trim()}“` : 'Keine Rezepte'}
          </p>
        )}
        {ready && (
          <ul className="flex flex-col p-1">
            {visible.map((r) => {
              const selected = value?.id === r.id
              return (
                <li key={r.id}>
                  <TriggerButton
                    variant="bare"
                    aria-pressed={selected}
                    onClick={() => onChange(r)}
                    className={cn(
                      'flex min-h-8 w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-sm hover:bg-muted touch:min-h-10',
                      selected && 'bg-muted font-medium',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      <TagText value={r.name} />
                    </span>
                    {selected && <Check aria-hidden className="size-4 shrink-0" />}
                  </TriggerButton>
                </li>
              )
            })}
          </ul>
        )}
        <div ref={sentinelRef} aria-hidden className="h-1" />
        {ready && search.loadingMore && <PickerSkeleton rows={1} />}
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

function PickerSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div data-testid="recipe-picker-skeleton" className="flex flex-col gap-2 p-3">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-4 w-3/4" />
      ))}
    </div>
  )
}
