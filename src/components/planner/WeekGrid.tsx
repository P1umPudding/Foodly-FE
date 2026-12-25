// The desktop week: 7 days × the plan's slots of cards, as in the design concept (#861). A cell shows two entries, the first with
// its photo; from three on, „+n weitere“ opens the cell to all of them. An empty cell is one dashed „+“ (#667). In a
// filled one the „+“ shows on hover or keyboard focus, always on touch; so does each entry's „⋯“ (#668).
import { useEffect, useRef, useState } from 'react'
import { Button, cn } from '@postxl/ui-components'
import { Plus } from 'lucide-react'
import type { Group, MealPlanEntry } from '../../api/protocol'
import { formatDayLabel } from '../../planner/dates'
import type { PlanDay } from '../../planner/grouping'
import { LOOSE_ROW, type SlotRow } from '../../planner/slots'
import { useCoarsePointer } from '../../hooks/useCoarsePointer'
import { FOCUS_RING } from '../focusRing'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { PlannerEntry } from './PlannerEntry'
import { SlotLabel } from './SlotLabel'
import { TodayBadge } from './TodayBadge'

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
  onAdd: (date: Date, row: SlotRow) => void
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
  const coarse = useCoarsePointer()
  const groupName = (id: number | null) => groups.find((g) => g.id === id)?.name

  return (
    <div data-testid="week-grid" className="grid grid-cols-[auto_repeat(7,minmax(0,1fr))] gap-1.5 min-[1101px]:gap-2">
      <div />
      {days.map((day) => (
        <div
          key={day.iso}
          aria-current={day.iso === today ? 'date' : undefined}
          className={cn(
            'flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-1.5 py-1 text-sm font-semibold tabular-nums',
            day.iso !== today && 'text-muted-foreground',
          )}
        >
          {formatDayLabel(day.date)}
          {day.iso === today && <TodayBadge />}
        </div>
      ))}
      {(days[0]?.rows ?? []).map(({ row }, i) => (
        <div key={row.key} className="contents">
          {/* The longest slot name (30 characters) wraps instead of taking the days' width. */}
          <div className="max-w-24 pt-2 pr-1 text-xs font-semibold text-muted-foreground">
            <SlotLabel name={row.name} look={row.look} className="items-start" />
          </div>
          {days.map((day) => {
            const key = `${day.iso}-${row.key}`
            const entries = day.rows[i].entries
            const expanded = open.has(key)
            const shown = expanded ? entries : entries.slice(0, VISIBLE)
            const hidden = entries.length - shown.length
            // Nothing to plan or read there, so nothing to announce either.
            const blank = row === LOOSE_ROW && entries.length === 0
            return (
              <div
                key={key}
                ref={(el) => {
                  if (el) cells.current.set(key, el)
                  else cells.current.delete(key)
                }}
                role={blank ? undefined : 'group'}
                tabIndex={expanded ? -1 : undefined}
                aria-label={blank ? undefined : `${formatDayLabel(day.date)}, ${row.name}`}
                className={`group/cell relative flex min-h-30 min-w-0 flex-col gap-1 rounded-lg focus-visible:ring-ring/50 ${FOCUS_RING}`}
              >
                {shown.map((e, n) => (
                  <PlannerEntry
                    key={e.id}
                    entry={e}
                    groupName={groupName(e.groupId)}
                    row={row}
                    variant="cell"
                    photo={n === 0}
                    className={entries.length === 1 ? 'grow' : undefined}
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
                {/* Always the cell's last child, however full it is: the focus stays on it after planning an entry. */}
                {row !== LOOSE_ROW && (
                  <AddButton
                    place={entries.length === 0 ? 'field' : coarse || hidden > 0 ? 'below' : 'foot'}
                    label={`${formatDayLabel(day.date)}, ${row.name}: einplanen`}
                    onClick={() => onAdd(day.date, row)}
                  />
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

// An empty cell is all button. In a filled one it stands below the cards on touch and beside „+n weitere“; with a mouse
// it hides until hover, so it lies over the last card's foot, left of „⋯“, and leaves no gap below the cards.
const ADD_PLACES = {
  field:
    'flex grow cursor-pointer items-center justify-center rounded-lg border border-dashed border-border-strong text-muted-foreground hover:bg-hover hover:text-foreground',
  below: 'mt-auto self-end',
  foot: 'absolute right-7 bottom-[5px] z-10 bg-card',
}

function AddButton({ place, label, onClick }: { place: keyof typeof ADD_PLACES; label: string; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <TriggerButton
          variant={place === 'field' ? 'bare' : 'ghost'}
          size="iconXs"
          aria-label={label}
          onClick={onClick}
          className={cn(
            place !== 'field' &&
              'text-muted-foreground opacity-0 group-hover/cell:opacity-100 focus-visible:opacity-100 touch:size-10 touch:opacity-100',
            ADD_PLACES[place],
          )}
        >
          <Plus aria-hidden className="size-4" />
        </TriggerButton>
      </TooltipTrigger>
      <TooltipContent>Einplanen</TooltipContent>
    </Tooltip>
  )
}
