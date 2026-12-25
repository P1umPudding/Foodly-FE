// The phone week: one section per day with a sticky day head, the plan's slots as rows below (DayMeals). Opening
// a week that contains today scrolls to today.
import { useEffect, useRef } from 'react'
import { cn } from '@postxl/ui-components'
import type { Group, MealPlanEntry } from '../../api/protocol'
import { formatDayLabel } from '../../planner/dates'
import type { PlanDay } from '../../planner/grouping'
import type { SlotRow } from '../../planner/slots'
import { DayMeals } from './DayMeals'
import { TodayBadge } from './TodayBadge'

export function WeekList({
  days,
  today,
  groups,
  onAdd,
  onEdit,
}: {
  days: PlanDay[]
  today: string
  groups: Group[]
  onAdd: (date: Date, row: SlotRow) => void
  onEdit: (entry: MealPlanEntry) => void
}) {
  const todayRef = useRef<HTMLElement>(null)
  const weekKey = days[0]?.iso

  // Once per week shown: a quiet refresh keeps this list mounted and must not jump. `instant`, not smooth: the page
  // opens there. The root's scroll-padding keeps the day head clear of the site nav.
  useEffect(() => {
    todayRef.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' })
  }, [weekKey])

  return (
    <div className="flex flex-col gap-4">
      {days.map((day) => {
        const isToday = day.iso === today
        const headingId = `planner-day-${day.iso}`
        return (
          <section
            key={day.iso}
            ref={isToday ? todayRef : undefined}
            aria-labelledby={headingId}
            aria-current={isToday ? 'date' : undefined}
          >
            <h3
              id={headingId}
              className={cn(
                // z-20: over the rows' own layers, which scroll beneath it.
                'sticky top-(--site-nav-h) z-20 flex items-center gap-2 bg-background py-1.5 text-sm font-semibold tabular-nums',
                !isToday && 'text-muted-foreground',
              )}
            >
              {formatDayLabel(day.date)}
              {isToday && <TodayBadge />}
            </h3>
            <DayMeals day={day} groups={groups} onAdd={(row) => onAdd(day.date, row)} onEdit={onEdit} />
          </section>
        )
      })}
    </div>
  )
}
