// The phone week (spec, designer 16.12.): one section per day with a sticky day head, the three meals below. Opening
// a week that contains today scrolls to today.
import { useEffect, useRef } from 'react'
import type { Group } from '../../api/protocol'
import { formatDayLabel } from '../../planner/dates'
import { MEAL_LABELS, type PlanDay } from '../../planner/grouping'
import { PlannerEntry } from './PlannerEntry'

export function WeekList({ days, today, groups }: { days: PlanDay[]; today: string; groups: Group[] }) {
  const todayRef = useRef<HTMLElement>(null)
  const weekKey = days[0]?.iso
  const groupName = (id: number | null) => groups.find((g) => g.id === id)?.name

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
            <div className="flex flex-col divide-y divide-divider">
              {day.meals.map(({ meal, entries }) => (
                <div key={meal} className="flex flex-col gap-1.5 py-2">
                  <span className="text-xs text-muted-foreground">{MEAL_LABELS[meal]}</span>
                  {entries.length === 0 && <span className="text-sm text-muted-foreground">Nichts geplant</span>}
                  {entries.map((e) => (
                    <PlannerEntry key={e.id} entry={e} groupName={groupName(e.groupId)} variant="row" />
                  ))}
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
