// The planner's loading state in list form; also the route's fallback while the page's chunk loads.
import { Skeleton } from '../Skeleton'

export function PlannerSkeleton() {
  return (
    <div data-testid="planner-skeleton" className="flex flex-col gap-5">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-64 max-w-full" />
          <Skeleton className="h-4 w-48 max-w-full" />
        </div>
      ))}
    </div>
  )
}
