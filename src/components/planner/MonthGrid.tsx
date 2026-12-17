// The month (issue #666, designer 16.12.): whole weeks from Monday. On the desktop a cell shows up to two entries
// (dot + name) plus „+n“, on the phone the date and up to three dots. Every day is one button that selects it; the
// page shows the selected day's list below the grid. Days of the neighbouring months are dimmed.
import { cn } from '@postxl/ui-components'
import type { MealPlanEntry } from '../../api/protocol'
import { useCategories, useTags } from '../../catalog/CatalogProvider'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { formatDayLabel, WEEKDAYS_FROM_MONDAY } from '../../planner/dates'
import type { PlanDay } from '../../planner/grouping'
import { TriggerButton } from '../TriggerButton'
import { EntryDot, EntryName, entryText } from './EntryDot'

export const MONTH_CELL_ENTRIES = 2
export const MONTH_CELL_DOTS = 3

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
  const categories = useCategories().list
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
        const entries: MealPlanEntry[] = day.meals.flatMap((m) => m.entries)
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
        const shared = {
          // On the phone the dots carry no names; the desktop cell's names are read along with the day.
          'aria-label':
            desktop && entries.length > 0 ? `${label}: ${entries.map((e) => entryText(e, tags)).join(', ')}` : label,
          'aria-pressed': isSelected,
          'aria-current': isToday ? ('date' as const) : undefined,
          onClick: () => onSelect(day.date),
        }

        if (desktop) {
          const hidden = entries.length - MONTH_CELL_ENTRIES
          return (
            <TriggerButton
              key={day.iso}
              variant="bare"
              {...shared}
              className={cn(
                'flex min-h-24 min-w-0 flex-col items-stretch gap-1 border-r border-b border-divider p-1.5 text-left text-sm hover:bg-muted/60',
                outside && 'text-muted-foreground',
                isSelected && 'bg-muted hover:bg-muted',
              )}
            >
              <span className="flex">{dateMark}</span>
              {entries.slice(0, MONTH_CELL_ENTRIES).map((e) => (
                <span key={e.id} className={cn('flex min-w-0 items-center gap-1.5 text-xs', outside && 'opacity-60')}>
                  <EntryDot entry={e} categories={categories} />
                  <EntryName entry={e} />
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
            <span className={cn('flex h-1.5 gap-0.5', outside && 'opacity-60')}>
              {entries.slice(0, MONTH_CELL_DOTS).map((e) => (
                <EntryDot key={e.id} entry={e} categories={categories} />
              ))}
            </span>
          </TriggerButton>
        )
      })}
    </div>
  )
}
