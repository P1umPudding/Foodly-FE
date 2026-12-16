// The planner's loading state in the shape of the week: the 7 × 3 grid on the desktop, the list of days on the phone.
// Also the route's fallback while the page's chunk loads.
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { Skeleton } from '../Skeleton'

export function PlannerSkeleton() {
  const desktop = useIsDesktop()
  if (desktop) {
    return (
      <div
        data-testid="planner-skeleton"
        className="grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] border-t border-l border-divider"
      >
        {Array.from({ length: 32 }, (_, i) => (
          <div key={i} className="min-h-16 border-r border-b border-divider p-2">
            {i > 8 && i % 8 !== 0 && i % 3 !== 0 && <Skeleton className="h-4 w-4/5" />}
          </div>
        ))}
      </div>
    )
  }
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
