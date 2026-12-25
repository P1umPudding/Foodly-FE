// One day's three meals with every entry: the phone week's day sections and the list under the month grid. An empty
// meal is a row „Frühstück planen“ with a dashed „+“ square, a filled one has a „+“ beside its first entry (#667, #861).
import { Plus } from 'lucide-react'
import type { Group, Meal, MealPlanEntry } from '../../api/protocol'
import { formatDayLabel } from '../../planner/dates'
import { MEAL_LABELS, type PlanDay } from '../../planner/grouping'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { DayNutrition } from './DayNutrition'
import { PlannerEntry } from './PlannerEntry'

export function DayMeals({
  day,
  groups,
  onAdd,
  onEdit,
}: {
  day: PlanDay
  groups: Group[]
  onAdd: (meal: Meal) => void
  onEdit: (entry: MealPlanEntry) => void
}) {
  const groupName = (id: number | null) => groups.find((g) => g.id === id)?.name
  return (
    <div className="flex flex-col">
      {day.meals.map(({ meal, entries }) => {
        const cell = `${formatDayLabel(day.date)}, ${MEAL_LABELS[meal]}`
        const label = `${cell}: einplanen`
        if (entries.length === 0) {
          return (
            <TriggerButton
              key={meal}
              variant="bare"
              aria-label={label}
              onClick={() => onAdd(meal)}
              className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md px-1 py-1 text-left text-sm text-muted-foreground hover:text-foreground"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-dashed border-border-strong">
                <Plus aria-hidden className="size-4" />
              </span>
              {MEAL_LABELS[meal]} planen
            </TriggerButton>
          )
        }
        return (
          <div key={meal} role="group" aria-label={cell} className="flex items-start gap-1">
            <div className="flex min-w-0 flex-1 flex-col">
              {entries.map((e) => (
                <PlannerEntry
                  key={e.id}
                  entry={e}
                  groupName={groupName(e.groupId)}
                  variant="row"
                  onEdit={() => onEdit(e)}
                />
              ))}
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <TriggerButton
                  variant="ghost"
                  size="iconSm"
                  aria-label={label}
                  onClick={() => onAdd(meal)}
                  className="my-2 shrink-0 text-muted-foreground touch:my-1 touch:size-10"
                >
                  <Plus aria-hidden className="size-4" />
                </TriggerButton>
              </TooltipTrigger>
              <TooltipContent>Einplanen</TooltipContent>
            </Tooltip>
          </div>
        )
      })}
      {/* Keyed by day: the month list reuses this component for the selected day, whose row starts closed and unseen. */}
      <DayNutrition key={day.iso} entries={day.meals.flatMap((m) => m.entries)} />
    </div>
  )
}
