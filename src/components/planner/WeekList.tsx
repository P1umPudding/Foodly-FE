// The phone week (spec, designer 16.12.): one section per day with a sticky day head, the three meals below. Opening
// a week that contains today scrolls to today.
import { useEffect, useRef } from 'react'
import type { Group, Meal, MealPlanEntry } from '../../api/protocol'
import { formatDayLabel } from '../../planner/dates'
import type { PlanDay } from '../../planner/grouping'
import { DayMeals } from './DayMeals'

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
  onAdd: (date: Date, meal: Meal) => void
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
              className="sticky top-(--site-nav-h) z-10 flex items-center gap-2 bg-background py-1.5 text-sm font-semibold tabular-nums"
            >
              {formatDayLabel(day.date)}
              {isToday && <span className="rounded-full bg-sidebar-accent px-2 py-0.5 text-xs font-medium">Heute</span>}
            </h3>
            <DayMeals day={day} groups={groups} onAdd={(meal) => onAdd(day.date, meal)} onEdit={onEdit} />
          </section>
        )
      })}
    </div>
  )
}
