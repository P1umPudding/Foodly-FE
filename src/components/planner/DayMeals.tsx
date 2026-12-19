// One day's three meals with every entry: the phone week's day sections and the list under the month grid. An empty
// meal is a dashed „+ Frühstück“ row, a filled one has a „+“ beside its name (#667, spec: designer 16.12.).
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
    <div className="flex flex-col divide-y divide-divider">
      {day.meals.map(({ meal, entries }) => {
        const label = `${formatDayLabel(day.date)}, ${MEAL_LABELS[meal]}: einplanen`
        return (
          <div key={meal} className="flex flex-col gap-1.5 py-2">
            {entries.length === 0 ? (
              <TriggerButton
                variant="bare"
                aria-label={label}
                onClick={() => onAdd(meal)}
                className="flex min-h-10 items-center gap-1.5 rounded-md border border-dashed border-border px-3 text-left text-sm text-muted-foreground hover:text-foreground"
              >
                <Plus aria-hidden className="size-4" />
                {MEAL_LABELS[meal]}
              </TriggerButton>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">{MEAL_LABELS[meal]}</span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <TriggerButton
                        variant="ghost"
                        size="iconSm"
                        aria-label={label}
                        onClick={() => onAdd(meal)}
                        className="-my-1 text-muted-foreground touch:size-10"
                      >
                        <Plus aria-hidden className="size-4" />
                      </TriggerButton>
                    </TooltipTrigger>
                    <TooltipContent>Einplanen</TooltipContent>
                  </Tooltip>
                </div>
                {entries.map((e) => (
                  <PlannerEntry
                    key={e.id}
                    entry={e}
                    groupName={groupName(e.groupId)}
                    variant="row"
                    onEdit={() => onEdit(e)}
                  />
                ))}
              </>
            )}
          </div>
        )
      })}
      {/* Keyed by day: the month list reuses this component for the selected day, whose row starts closed and unseen. */}
      <DayNutrition key={day.iso} entries={day.meals.flatMap((m) => m.entries)} />
    </div>
  )
}
