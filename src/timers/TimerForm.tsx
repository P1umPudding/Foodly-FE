import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { Play } from 'lucide-react'
import { Button, Input } from '@postxl/ui-components'
import { useTimers } from './TimerProvider'
import { WheelPicker } from './WheelPicker'

const QUICK_MINUTES = [5, 10, 15, 30]
type Duration = { h: number; m: number; s: number }
const DEFAULT: Duration = { h: 0, m: 5, s: 0 }

// Three wheels instead of a free text field (#387): every value they can hold is a valid duration up to 99:59:59,
// so the only invalid one left is 00:00:00.
export function TimerForm() {
  const { add } = useTimers()
  const [label, setLabel] = useState('')
  const [duration, setDuration] = useState<Duration>(DEFAULT)
  // Open text fields per wheel. While one is open, "Starten" stays enabled: the click blurs the field first, which
  // commits the typed value, and a disabled button would swallow that click.
  const [editing, setEditing] = useState<Record<string, boolean>>({})
  const headingId = useId()

  const totalSeconds = duration.h * 3600 + duration.m * 60 + duration.s
  const anyEditing = Object.values(editing).some(Boolean)
  const editingOf = (key: keyof Duration) => (on: boolean) => setEditing((prev) => ({ ...prev, [key]: on }))

  const start = (e: FormEvent) => {
    e.preventDefault()
    // Also guards a submit by Enter in the name field.
    if (totalSeconds <= 0) return
    add({ label: label.trim(), durationMs: totalSeconds * 1000 })
    setLabel('')
    setDuration(DEFAULT)
  }

  return (
    <form onSubmit={start} aria-labelledby={headingId} noValidate>
      <div id={headingId} className="mb-2 text-xs font-semibold text-muted-foreground">
        Neuer Timer
      </div>
      <Input
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder="Name (optional)"
        aria-label="Timer-Name"
        autoComplete="off"
        className="mb-2 phone:h-10 touch:h-10"
      />

      <div className="mb-2 grid grid-cols-4 gap-1.5">
        {QUICK_MINUTES.map((min) => (
          <Button
            key={min}
            type="button"
            variant="outline"
            size="smLow"
            onClick={() => setDuration({ h: 0, m: min, s: 0 })}
            className="phone:h-10 touch:h-10"
          >
            {min} min
          </Button>
        ))}
      </div>

      <div className="mb-2 flex items-center justify-center gap-1 tabular-nums" aria-label="Dauer" role="group">
        <WheelPicker
          label="Stunden"
          value={duration.h}
          onChange={(h) => setDuration((d) => ({ ...d, h }))}
          max={99}
          wrap={false}
          onEditingChange={editingOf('h')}
        />
        <span aria-hidden className="text-lg text-muted-foreground">
          :
        </span>
        <WheelPicker
          label="Minuten"
          value={duration.m}
          onChange={(m) => setDuration((d) => ({ ...d, m }))}
          max={59}
          wrap
          onEditingChange={editingOf('m')}
        />
        <span aria-hidden className="text-lg text-muted-foreground">
          :
        </span>
        <WheelPicker
          label="Sekunden"
          value={duration.s}
          onChange={(s) => setDuration((d) => ({ ...d, s }))}
          max={59}
          wrap
          onEditingChange={editingOf('s')}
        />
      </div>

      <Button type="submit" disabled={totalSeconds <= 0 && !anyEditing} className="w-full phone:h-10 touch:h-10">
        <Play />
        Starten
      </Button>
    </form>
  )
}
