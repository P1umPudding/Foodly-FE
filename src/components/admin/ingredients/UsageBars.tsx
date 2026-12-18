// Horizontal bars of the analysis' top 20 (spec, „Balken“): the width relative to the largest value, rounded to 5 %
// steps. Tailwind only builds classes written out in the code, hence the literal list instead of a computed width.
import { Card } from '@postxl/ui-components'

export const BAR_LIMIT = 20

export const BAR_WIDTHS = [
  'w-[5%]',
  'w-[10%]',
  'w-[15%]',
  'w-[20%]',
  'w-[25%]',
  'w-[30%]',
  'w-[35%]',
  'w-[40%]',
  'w-[45%]',
  'w-[50%]',
  'w-[55%]',
  'w-[60%]',
  'w-[65%]',
  'w-[70%]',
  'w-[75%]',
  'w-[80%]',
  'w-[85%]',
  'w-[90%]',
  'w-[95%]',
  'w-full',
] as const

// Any value above zero gets at least the first step, so it stays visible.
export function barWidth(value: number, max: number): (typeof BAR_WIDTHS)[number] {
  if (max <= 0) return BAR_WIDTHS[0]
  const step = Math.round((value / max) * BAR_WIDTHS.length)
  return BAR_WIDTHS[Math.min(Math.max(step, 1), BAR_WIDTHS.length) - 1]
}

export type Bar = { id: string; label: string; value: number }

export function UsageBars({ bars, title }: { bars: readonly Bar[]; title: string }) {
  const shown = bars.slice(0, BAR_LIMIT)
  if (shown.length === 0) return null
  const max = Math.max(...shown.map((b) => b.value))
  return (
    <Card className="gap-2 p-4">
      <h2 className="text-sm font-medium">{title}</h2>
      <ol aria-label={title} className="flex flex-col gap-1">
        {shown.map((b) => (
          <li
            key={b.id}
            className="grid grid-cols-[minmax(0,10rem)_1fr] items-center gap-3 phone:grid-cols-[minmax(0,7rem)_1fr]"
          >
            <span className="truncate text-sm">{b.label}</span>
            <span className="flex items-center gap-2">
              <span className="min-w-0 flex-1">
                <span
                  data-testid="bar"
                  className={`block h-2.5 rounded-sm bg-foreground/70 ${barWidth(b.value, max)}`}
                />
              </span>
              <span className="w-10 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                {b.value.toLocaleString('de-DE')}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  )
}
