// One day's three meals with every entry: the phone week's day sections and the list under the month grid.
import type { Group } from '../../api/protocol'
import { MEAL_LABELS, type PlanDay } from '../../planner/grouping'
import { PlannerEntry } from './PlannerEntry'

export function DayMeals({ day, groups }: { day: PlanDay; groups: Group[] }) {
  const groupName = (id: number | null) => groups.find((g) => g.id === id)?.name
  return (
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
  )
}
