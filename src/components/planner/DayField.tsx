// One day: a button with the calendar in a popover, or (`inline`, in bottom sheets) the calendar itself.
import { useState } from 'react'
import { Calendar, Popover, PopoverContent, PopoverTrigger } from '@postxl/ui-components'
import { CalendarDays } from 'lucide-react'
import { formatDayLabel } from '../../planner/dates'
import { TriggerButton } from '../TriggerButton'
import { calendarText } from './calendarText'

export function DayField({
  date,
  onChange,
  inline,
  min,
  format = formatDayLabel,
}: {
  date: Date
  onChange: (d: Date) => void
  inline: boolean
  // The first day that can be picked.
  min?: Date
  format?: (d: Date) => string
}) {
  const [open, setOpen] = useState(false)
  const calendar = (
    <Calendar
      mode="single"
      required
      selected={date}
      defaultMonth={date}
      weekStartsOn={1}
      disabled={min && { before: min }}
      onSelect={(d: Date | undefined) => {
        if (!d) return
        onChange(d)
        setOpen(false)
      }}
      {...calendarText}
    />
  )
  if (inline) {
    return (
      <div className="flex flex-col items-start gap-1">
        <span className="text-sm font-medium tabular-nums">{format(date)}</span>
        {calendar}
      </div>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <TriggerButton
          variant="outline"
          className="justify-start gap-2 self-start tabular-nums"
          aria-label={`Tag: ${format(date)}`}
        >
          <CalendarDays aria-hidden className="size-4" />
          {format(date)}
        </TriggerButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        {calendar}
      </PopoverContent>
    </Popover>
  )
}
