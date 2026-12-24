// The ingredients to take over (#826), by recipe (and planned day), each with a tick.
import { useId } from 'react'
import { Badge, Checkbox, Label, cn } from '@postxl/ui-components'
import { itemQuantity } from '../../shopping/items'
import type { TakeoverGroup, TakeoverRow } from '../../shopping/takeover'
import { ROW_DIVIDER } from '../rowDivider'
import { TagText } from '../TagText'

type RowState = {
  isTicked: (row: TakeoverRow) => boolean
  /** Rows already on the list: they stay ticked and can't be taken back here. */
  sent: ReadonlySet<string>
  disabled: boolean
  onToggle: (row: TakeoverRow) => void
}

export function TakeoverPreview({ groups, ...rows }: { groups: TakeoverGroup[] } & RowState) {
  const id = useId()
  return (
    <div className="flex flex-col gap-4 max-h-[50dvh] overflow-y-auto">
      {groups.map((group) => (
        <section key={group.key} aria-labelledby={`${id}-${group.key}`}>
          <h3 id={`${id}-${group.key}`} className="py-1 text-sm font-semibold wrap-anywhere">
            <TagText value={group.title} />
            {group.day && (
              <>
                {' '}
                <span className="font-normal text-muted-foreground">· {group.day}</span>
              </>
            )}
          </h3>
          <ul aria-labelledby={`${id}-${group.key}`} className="flex flex-col">
            {group.rows.map((row) => (
              <PreviewRow key={row.key} row={row} {...rows} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** Also the rows of „Mehrere auf einmal“ (#838). */
export function PreviewRow({ row, isTicked, sent, disabled, onToggle }: { row: TakeoverRow } & RowState) {
  const id = useId()
  const { name, amount = null, unit = null, note } = row.input
  const quantity = itemQuantity({ amount, unit })
  const isSent = sent.has(row.key)
  return (
    <li className={cn(ROW_DIVIDER, 'flex items-center gap-3 rounded-md px-1 hover:bg-muted')}>
      <Checkbox
        id={id}
        checked={isSent || isTicked(row)}
        onChange={() => onToggle(row)}
        disabled={disabled || isSent}
        checkIcon="check"
        aria-label={name}
        aria-describedby={`${id}-details`}
        className="relative z-10 shrink-0 gap-0"
      />
      {/* after: spreads the label over the row, as on the list itself. */}
      <Label
        htmlFor={id}
        className="static flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1 text-sm leading-snug font-normal after:absolute after:inset-0 touch:min-h-11"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="wrap-anywhere">{name}</span>
          <span id={`${id}-details`} className="text-xs wrap-anywhere text-muted-foreground">
            <span className="sr-only">{[quantity, row.pantry && 'Vorrat'].filter(Boolean).join(', ')} </span>
            {note}
            {isSent && <span className="block">schon hinzugefügt</span>}
          </span>
        </span>
        {row.pantry && (
          <Badge aria-hidden variant="outline" className="shrink-0 font-normal">
            Vorrat
          </Badge>
        )}
        {quantity && (
          <span aria-hidden className="shrink-0 text-muted-foreground tabular-nums">
            {quantity}
          </span>
        )}
      </Label>
    </li>
  )
}
