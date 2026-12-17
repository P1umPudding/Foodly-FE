// The desktop week (spec, designer 16.12.): 7 days × 3 meals. A cell shows two entries; from three on, „+n weitere“
// opens the cell to all of them. „+“ plans into the cell (#667): shown on hover or keyboard focus, always on touch;
// so is each entry's „⋯“ (#668).
import { useEffect, useRef, useState } from 'react'
import { Button, cn } from '@postxl/ui-components'
import { Plus } from 'lucide-react'
import type { Group, Meal, MealPlanEntry } from '../../api/protocol'
import { formatDayLabel } from '../../planner/dates'
import { MEAL_LABELS, type PlanDay } from '../../planner/grouping'
import { MEALS } from '../../api/mealPlan'
import { FOCUS_RING } from '../focusRing'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { PlannerEntry } from './PlannerEntry'

const VISIBLE = 2

export function WeekGrid({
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
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  // „+n weitere“ disappears once its cell is open; focus moves to the cell instead of falling back to the page.
  const cells = useRef(new Map<string, HTMLDivElement>())
  const [focusCell, setFocusCell] = useState<string | null>(null)
  useEffect(() => {
    if (focusCell === null) return
    cells.current.get(focusCell)?.focus()
    setFocusCell(null)
  }, [focusCell])
  const groupName = (id: number | null) => groups.find((g) => g.id === id)?.name

  return (
    <div
      data-testid="week-grid"
      className="grid grid-cols-[auto_repeat(7,minmax(0,1fr))] border-t border-l border-divider"
    >
      <div className="border-r border-b border-divider" />
      {days.map((day) => (
        <div
          key={day.iso}
          aria-current={day.iso === today ? 'date' : undefined}
          className="border-r border-b border-divider px-2 py-1.5 text-sm tabular-nums"
        >
          <span className={cn(day.iso === today && 'rounded-full bg-sidebar-accent px-2 py-0.5 font-semibold')}>
            {formatDayLabel(day.date)}
          </span>
        </div>
      ))}
      {MEALS.map((meal, row) => (
        <div key={meal} className="contents">
          <div className="border-r border-b border-divider px-2 py-2 text-xs text-muted-foreground">
            {MEAL_LABELS[meal]}
          </div>
          {days.map((day) => {
            const key = `${day.iso}-${meal}`
            const entries = day.meals[row].entries
            const expanded = open.has(key)
            const shown = expanded ? entries : entries.slice(0, VISIBLE)
            const hidden = entries.length - shown.length
            return (
              <div
                key={key}
                ref={(el) => {
                  if (el) cells.current.set(key, el)
                  else cells.current.delete(key)
                }}
                role="group"
                tabIndex={expanded ? -1 : undefined}
                aria-label={`${formatDayLabel(day.date)}, ${MEAL_LABELS[meal]}`}
                className={`group/cell flex min-h-16 min-w-0 flex-col gap-1 border-r border-b border-divider p-1.5 focus-visible:ring-ring/50 ${FOCUS_RING}`}
              >
                {shown.map((e) => (
                  <PlannerEntry
                    key={e.id}
                    entry={e}
                    groupName={groupName(e.groupId)}
                    variant="cell"
                    onEdit={() => onEdit(e)}
                  />
                ))}
                {hidden > 0 && (
                  <Button
                    variant="ghost"
                    size="xs"
                    className="self-start px-1 text-muted-foreground touch:h-10"
                    onClick={() => {
                      setOpen((s) => new Set(s).add(key))
                      setFocusCell(key)
                    }}
                  >
                    +{hidden} weitere
                  </Button>
                )}
                <AddButton
                  label={`${formatDayLabel(day.date)}, ${MEAL_LABELS[meal]}: einplanen`}
                  onClick={() => onAdd(day.date, meal)}
                />
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <TriggerButton
          variant="ghost"
          size="iconXs"
          aria-label={label}
          onClick={onClick}
          className="mt-auto self-end text-muted-foreground opacity-0 group-hover/cell:opacity-100 focus-visible:opacity-100 touch:size-10 touch:opacity-100"
        >
          <Plus aria-hidden className="size-4" />
        </TriggerButton>
      </TooltipTrigger>
      <TooltipContent>Einplanen</TooltipContent>
    </Tooltip>
  )
}
