// The planner's loading state in the shape of the view: the week's cards on the desktop and its days with rows on
// the phone, or the month's grid. Also the route's fallback while the page's chunk loads (the week).
import { cn } from '@postxl/ui-components'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { WEEKDAYS_FROM_MONDAY } from '../../planner/dates'
import type { PlannerView } from '../../planner/urlState'
import { Skeleton } from '../Skeleton'

// `days`: the month grid's 35 or 42 days, so the layout doesn't jump when the entries arrive.
// `rows`: the week's slots, once they are known.
export function PlannerSkeleton({
  view = 'week',
  days = 35,
  rows = 3,
}: {
  view?: PlannerView
  days?: number
  rows?: number
}) {
  const desktop = useIsDesktop()
  if (view === 'month') {
    return (
      <div
        data-testid="planner-skeleton"
        className={cn('grid grid-cols-7', desktop ? 'border-t border-l border-divider' : 'gap-y-1')}
      >
        {WEEKDAYS_FROM_MONDAY.map((weekday) => (
          <div
            key={weekday}
            aria-hidden
            className={cn(
              'py-1 text-center text-xs text-muted-foreground',
              desktop && 'border-r border-b border-divider px-2 text-left',
            )}
          >
            {weekday}
          </div>
        ))}
        {Array.from({ length: days }, (_, i) => (
          <div
            key={i}
            className={desktop ? 'min-h-28 border-r border-b border-divider p-2' : 'flex h-12 justify-center'}
          >
            <Skeleton className={desktop ? 'h-4 w-5' : 'mt-2 h-4 w-5'} />
          </div>
        ))}
      </div>
    )
  }
  if (desktop) {
    return (
      <div
        data-testid="planner-skeleton"
        className="grid grid-cols-[4rem_repeat(7,minmax(0,1fr))] gap-1.5 min-[1101px]:gap-2"
      >
        {Array.from({ length: 8 * (rows + 1) }, (_, i) =>
          i < 8 || i % 8 === 0 ? (
            <div key={i} className="px-1.5 py-1">
              {i > 0 && <Skeleton className="h-4 w-4/5" />}
            </div>
          ) : (
            <div key={i} className="min-h-30 overflow-hidden rounded-lg border">
              {i % 3 !== 0 && (
                <>
                  <Skeleton className="aspect-[16/10] w-full rounded-none" />
                  <Skeleton className="mx-2.5 mt-2 h-4 w-3/5" />
                </>
              )}
            </div>
          ),
        )}
      </div>
    )
  }
  return (
    <div data-testid="planner-skeleton" className="flex flex-col gap-4">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="flex flex-col">
          <Skeleton className="my-1.5 h-4 w-24" />
          {Array.from({ length: rows }, (_, row) => (
            <div key={row} className="flex min-h-12 items-center gap-3 px-1 py-1">
              <Skeleton className="size-9 shrink-0 rounded-lg" />
              <Skeleton className="h-4 w-48 max-w-full" />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
