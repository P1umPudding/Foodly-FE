import { TagTextField } from './TagTextField'
import { RowMenu } from './RowMenu'
import { useFieldRow } from './useFieldRow'
import { cn } from '@postxl/ui-components'

// Mockup `.ed-step`: grey number, a two-line field without resize grip (audit E10, E11), ⋮ menu. While the step is
// edited the field grows, and on phones takes the whole row (#638, useFieldRow).
export function StepRow({
  index,
  text,
  onChange,
  onUp,
  onDown,
  onRemove,
  onRemovedFocus,
  canMoveUp,
  canMoveDown,
}: {
  index: number
  text: string
  onChange: (text: string) => void
  onUp: () => void
  onDown: () => void
  onRemove: () => void
  onRemovedFocus?: () => void
  canMoveUp: boolean
  canMoveDown: boolean
}) {
  const row = useFieldRow()
  return (
    <div
      className={cn(
        'grid items-start',
        row.wide
          ? 'grid-cols-[0px_minmax(0,1fr)_0px] gap-x-0'
          : 'grid-cols-[28px_minmax(0,1fr)_30px] gap-2 touch:grid-cols-[28px_minmax(0,1fr)_40px]',
        row.rowMotion,
      )}
    >
      <div {...row.side}>
        <span className="mt-2 grid size-6 place-items-center rounded-full bg-muted text-xs font-semibold text-muted-foreground tabular-nums">
          {index + 1}
        </span>
      </div>
      <TagTextField
        multiline
        expandOnFocus
        onActiveChange={row.onActiveChange}
        aria-label={`Schritt ${index + 1}`}
        value={text}
        onValueChange={onChange}
      />
      <div {...row.side}>
        <RowMenu
          label={`Schritt ${index + 1}: Aktionen`}
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
          onUp={onUp}
          onDown={onDown}
          onRemove={onRemove}
          onRemovedFocus={onRemovedFocus}
        />
      </div>
    </div>
  )
}
