// The month (#666, #851): whole weeks from Monday. On the desktop a cell shows a line per used slot (icon + its first
// entry's name), on the phone the date and the used slots' icons; at most three, then „+n“. Every day is one button that
// selects it; the page shows the selected day's list below the grid. Days of the neighbouring months are dimmed.
import { cn } from '@postxl/ui-components'
import { useTags } from '../../catalog/CatalogProvider'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { formatDayLabel, WEEKDAYS_FROM_MONDAY } from '../../planner/dates'
import type { PlanDay } from '../../planner/grouping'
import { TriggerButton } from '../TriggerButton'
import { EntryName, entryText } from './EntryDot'
import { SlotIcon } from './SlotLabel'

const MAX_SLOTS = 3

const countLabel = (n: number) => (n === 0 ? 'nichts geplant' : n === 1 ? '1 Eintrag' : `${n} Einträge`)

export function MonthGrid({
  days,
  month,
  title,
  today,
  selected,
  onSelect,
}: {
  days: PlanDay[]
  // 0–11: the shown month; days of other months are dimmed.
  month: number
  title: string
  today: string
  selected: string
  onSelect: (date: Date) => void
}) {
  const desktop = useIsDesktop()
  const tags = useTags().byId

  return (
    <div
      role="group"
      aria-label={title}
      data-testid="month-grid"
      className={cn('grid grid-cols-7', desktop && 'border-t border-l border-divider')}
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
      {days.map((day) => {
        const used = day.rows.filter((r) => r.entries.length > 0)
        const shown = used.slice(0, MAX_SLOTS)
        const entries = used.flatMap((r) => r.entries)
        const isToday = day.iso === today
        const isSelected = day.iso === selected
        const outside = day.date.getMonth() !== month
        const dateMark = (
          <span
            className={cn(
              'tabular-nums',
              isToday && 'rounded-full bg-sidebar-accent px-2 py-0.5 font-semibold text-foreground',
              isSelected && 'font-semibold',
            )}
          >
            {day.date.getDate()}
          </span>
        )
        const label = `${formatDayLabel(day.date)}, ${countLabel(entries.length)}`
        const names = desktop ? entries.map((e) => entryText(e, tags)) : used.map((r) => r.row.name)
        const shared = {
          'aria-label': names.length > 0 ? `${label}: ${names.join(', ')}` : label,
          'aria-pressed': isSelected,
          'aria-current': isToday ? ('date' as const) : undefined,
          onClick: () => onSelect(day.date),
        }

        if (desktop) {
          const hidden = entries.length - shown.length
          return (
            <TriggerButton
              key={day.iso}
              variant="bare"
              {...shared}
              className={cn(
                'flex min-h-28 min-w-0 flex-col items-stretch gap-1 border-r border-b border-divider p-1.5 text-left text-sm hover:bg-muted/60',
                outside && 'text-muted-foreground',
                isSelected && 'bg-muted hover:bg-muted',
              )}
            >
              <span className="flex">{dateMark}</span>
              {shown.map(({ row, entries: [first] }) => (
                <span
                  key={row.key}
                  className={cn('flex min-w-0 items-center gap-1.5 text-xs', outside && 'opacity-60')}
                >
                  <SlotIcon look={row.look} />
                  <EntryName entry={first} />
                </span>
              ))}
              {hidden > 0 && <span className="text-xs text-muted-foreground">+{hidden}</span>}
            </TriggerButton>
          )
        }

        return (
          <TriggerButton
            key={day.iso}
            variant="bare"
            {...shared}
            className={cn(
              'flex h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-md text-sm',
              outside && 'text-muted-foreground',
              isSelected && 'bg-muted',
            )}
          >
            {dateMark}
            <span className="flex h-2.5 items-center gap-0.5 text-[10px] leading-none text-muted-foreground max-[389px]:gap-px max-[359px]:gap-0">
              {shown.map(({ row }) => (
                <SlotIcon
                  key={row.key}
                  look={row.look}
                  className={cn('size-2.5 max-[389px]:size-2', outside && 'opacity-60')}
                />
              ))}
              {used.length > shown.length && <span className="tracking-tighter">+{used.length - shown.length}</span>}
            </span>
          </TriggerButton>
        )
      })}
    </div>
  )
}
