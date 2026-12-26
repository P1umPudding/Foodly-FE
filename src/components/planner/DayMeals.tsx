// One day's slots with every entry: the phone week's day sections and the list under the month grid. An empty
// slot is a row „Frühstück planen“ with a dashed „+“ square, a filled one has a „+“ beside its first entry (#667, #861).
import { Plus } from 'lucide-react'
import type { Group, MealPlanEntry } from '../../api/protocol'
import { formatDayLabel } from '../../planner/dates'
import type { PlanDay } from '../../planner/grouping'
import { LOOSE_ROW, type SlotRow, slotTimeText } from '../../planner/slots'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { DayNutrition } from './DayNutrition'
import { PlannerEntry } from './PlannerEntry'
import { SlotLabel } from './SlotLabel'

export function DayMeals({
  day,
  groups,
  onAdd,
  onEdit,
}: {
  day: PlanDay
  groups: Group[]
  onAdd: (row: SlotRow) => void
  onEdit: (entry: MealPlanEntry) => void
}) {
  const groupName = (id: number | null) => groups.find((g) => g.id === id)?.name
  return (
    <div className="flex flex-col">
      {day.rows.map(({ row, entries }) => {
        const cell = `${formatDayLabel(day.date)}, ${row.name}`
        const label = `${cell}: einplanen`
        if (entries.length === 0) {
          if (row === LOOSE_ROW) return null
          return (
            <TriggerButton
              key={row.key}
              variant="bare"
              aria-label={row.look?.time ? `${cell}, ${slotTimeText(row.look.time)}: einplanen` : label}
              onClick={() => onAdd(row)}
              className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md px-1 py-1 text-left text-sm text-muted-foreground hover:text-foreground"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-dashed border-border-strong">
                <Plus aria-hidden className="size-4" />
              </span>
              <SlotLabel name={row.name} suffix=" planen" look={row.look} />
            </TriggerButton>
          )
        }
        return (
          <div key={row.key} role="group" aria-label={cell} className="flex items-start gap-1">
            <div className="flex min-w-0 flex-1 flex-col">
              {row === LOOSE_ROW && (
                <h4 className="px-1 pt-3 text-xs font-semibold text-muted-foreground">{row.name}</h4>
              )}
              {entries.map((e) => (
                <PlannerEntry
                  key={e.id}
                  entry={e}
                  groupName={groupName(e.groupId)}
                  row={row}
                  variant="row"
                  onEdit={() => onEdit(e)}
                />
              ))}
            </div>
            {row !== LOOSE_ROW && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <TriggerButton
                    variant="ghost"
                    size="iconSm"
                    aria-label={label}
                    onClick={() => onAdd(row)}
                    className="my-2 shrink-0 text-muted-foreground touch:my-1 touch:size-10"
                  >
                    <Plus aria-hidden className="size-4" />
                  </TriggerButton>
                </TooltipTrigger>
                <TooltipContent>Einplanen</TooltipContent>
              </Tooltip>
            )}
          </div>
        )
      })}
      {/* Keyed by day: the month list reuses this component for the selected day, whose row starts closed and unseen. */}
      <DayNutrition key={day.iso} entries={day.rows.flatMap((r) => r.entries)} />
    </div>
  )
}
