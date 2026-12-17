// A searchable, cursor-paged admin list (people, groups): search field, rows in a card, the three states
// (docs/architecture.md §4) and the infinite-scroll sentinel with its own retry.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Card } from '@postxl/ui-components'
import { GroupRowsSkeleton } from '../group/GroupRows'
import { SearchInput } from '../list/SearchInput'
import { EmptyState, ErrorState } from '../StateCard'
import type { PagedList } from '../../hooks/usePagedList'
import { userErrorText } from '../../lib/errorMessage'

const DEBOUNCE_MS = 300

// The search text, and the debounced value the list loads with.
export function useAdminSearch(): { text: string; setText: (q: string) => void; q: string } {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [text])
  return { text, setText, q }
}

export function AdminList<T>({
  list,
  search,
  searchLabel,
  label,
  noun,
  emptyIcon,
  children,
}: {
  list: PagedList<T>
  search: ReturnType<typeof useAdminSearch>
  searchLabel: string
  // The list's accessible name, e.g. „Personen“.
  label: string
  // Plural for the texts: „Personen“, „Gruppen“.
  noun: string
  emptyIcon: LucideIcon
  children: (item: T) => ReactNode
}) {
  const { items, status, hasMore, loadMore, loadMoreError, loadingMore } = list
  const sentinelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !hasMore || loadMoreError) return
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) loadMore()
    })
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, loadMore, loadMoreError])

  return (
    <div className="flex flex-col gap-3" aria-busy={status === 'loading' || loadingMore}>
      <SearchInput value={search.text} onChange={search.setText} label={searchLabel} placeholder={searchLabel} />
      {status === 'loading' && <GroupRowsSkeleton rows={4} testId="admin-list-skeleton" />}
      {status === 'error' && (
        <ErrorState
          title={`${noun} konnten nicht geladen werden`}
          description={userErrorText(list.error)}
          onRetry={list.reload}
        />
      )}
      {status === 'ready' && items.length === 0 && (
        <EmptyState
          icon={emptyIcon}
          title={search.q ? 'Keine Treffer' : `Noch keine ${noun}`}
          description={search.q ? `Für „${search.q}“ gibt es keine ${noun}.` : undefined}
        />
      )}
      {status === 'ready' && items.length > 0 && (
        <Card className="gap-0 p-1">
          <ul aria-label={label}>{items.map(children)}</ul>
        </Card>
      )}
      <div ref={sentinelRef} aria-hidden className="h-1" />
      {loadingMore && <GroupRowsSkeleton rows={2} testId="admin-list-more" />}
      {loadMoreError && !loadingMore && (
        <ErrorState
          compact
          title={`Weitere ${noun} konnten nicht geladen werden`}
          description={userErrorText(loadMoreError)}
          onRetry={list.retryLoadMore}
        />
      )}
    </div>
  )
}
