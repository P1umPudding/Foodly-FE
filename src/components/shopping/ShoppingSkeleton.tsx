// The shopping page's loading states: the open list, and with the side column also the route's fallback.
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { Skeleton } from '../Skeleton'

export function ShoppingSkeleton() {
  const desktop = useIsDesktop()
  return (
    <div className="flex gap-8">
      {desktop && (
        <div className="w-56 shrink-0">
          <ListsSkeleton />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <ListSkeleton />
      </div>
    </div>
  )
}

export function ListsSkeleton() {
  return (
    <div data-testid="shopping-lists-skeleton" className="flex flex-col gap-4 py-2">
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  )
}

export function ListSkeleton({ withTitle = true }: { withTitle?: boolean }) {
  return (
    <div data-testid="shopping-list-skeleton" className="flex flex-col gap-4">
      {withTitle && <Skeleton className="h-7 w-48 max-w-full" />}
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className={i % 2 === 0 ? 'h-5 w-3/4' : 'h-5 w-1/2'} />
      ))}
    </div>
  )
}
