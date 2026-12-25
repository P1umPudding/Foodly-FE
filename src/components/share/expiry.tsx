// „Ablauf“ of a new link: a fixed number of days, an own date or never.
import { useId, useState } from 'react'
import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@postxl/ui-components'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { addDays } from '../../planner/dates'
import { DayField } from '../planner/DayField'

type Choice = 'never' | '1' | '7' | '30' | 'date'
const LABEL: Record<Choice, string> = {
  '1': '1 Tag',
  '7': '7 Tage',
  '30': '30 Tage',
  never: 'Nie',
  date: 'Eigenes Datum',
}
const ORDER: Choice[] = ['1', '7', '30', 'date', 'never']
const DAY_MS = 24 * 60 * 60 * 1000
export const NOT_FUTURE = 'Das Datum muss in der Zukunft liegen.'

const dayFormat = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
const formatDay = (d: Date) => dayFormat.format(d)

export const expiryText = (expiresAt: string | null) =>
  expiresAt === null ? 'läuft nicht ab' : `läuft ab am ${formatDay(new Date(expiresAt))}`

export type Expiry = { choice: Choice; day: Date }

export function useExpiry() {
  return useState<Expiry>(() => ({ choice: '7', day: addDays(new Date(), 7) }))
}

// An own date lasts until that day ends where the user is. 'past': the dialog may have stayed open past midnight.
export function expiresAt({ choice, day }: Expiry): string | null | 'past' {
  if (choice === 'never') return null
  const until =
    choice === 'date'
      ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59)
      : new Date(Date.now() + Number(choice) * DAY_MS)
  return until.getTime() <= Date.now() ? 'past' : until.toISOString()
}

export function ExpiryField({
  value,
  onChange,
  disabled,
  children,
}: {
  value: Expiry
  onChange: (value: Expiry) => void
  disabled: boolean
  // Next to the select.
  children?: React.ReactNode
}) {
  const isDesktop = useIsDesktop()
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Ablauf</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={value.choice}
          onValueChange={(choice) => onChange({ ...value, choice: choice as Choice })}
          disabled={disabled}
        >
          <SelectTrigger id={id} className="min-w-36 flex-1">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ORDER.map((choice) => (
              <SelectItem key={choice} value={choice}>
                {LABEL[choice]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {children}
      </div>
      {value.choice === 'date' && (
        <div className="flex flex-col gap-1">
          <DayField
            date={value.day}
            onChange={(day) => onChange({ ...value, day })}
            inline={!isDesktop}
            min={addDays(new Date(), 0)}
            format={formatDay}
          />
          <p className="text-xs text-muted-foreground">Gilt bis zum Ende dieses Tages.</p>
        </div>
      )}
    </div>
  )
}
