import { cn } from '@postxl/ui-components'
import { ArrowDown, ArrowUp, Ellipsis, EllipsisVertical, Trash2 } from 'lucide-react'
import { ResponsiveMenu } from '../ResponsiveMenu'
import { TriggerButton } from '../TriggerButton'

// Moving and removing a row behind one menu (mockup `.ed-note`, `.ed-ing`, `.ed-step`, `.ed-sec-h`): ⋮ on rows,
// ⋯ on section heads. Drag & drop is deliberately not implemented, so there is no grip either.
export function RowMenu({
  label,
  icon = 'vertical',
  canMoveUp,
  canMoveDown,
  onUp,
  onDown,
  onRemove,
  onRemovedFocus,
  className,
}: {
  label: string
  icon?: 'vertical' | 'horizontal'
  canMoveUp: boolean
  canMoveDown: boolean
  onUp: () => void
  onDown: () => void
  onRemove: () => void
  // After "Entfernen" the trigger is gone; without a target Radix would drop focus on the page.
  onRemovedFocus?: () => void
  className?: string
}) {
  const Icon = icon === 'vertical' ? EllipsisVertical : Ellipsis
  return (
    <ResponsiveMenu
      title={label}
      trigger={
        <TriggerButton
          variant="ghost"
          size="icon"
          aria-label={label}
          className={cn('size-[30px] touch:size-10', className)}
        >
          <Icon className="size-4" />
        </TriggerButton>
      }
      items={[
        { label: 'Nach oben', icon: ArrowUp, disabled: !canMoveUp, onSelect: onUp },
        { label: 'Nach unten', icon: ArrowDown, disabled: !canMoveDown, onSelect: onDown },
        { label: 'Entfernen', icon: Trash2, destructive: true, onSelect: onRemove, focus: onRemovedFocus },
      ]}
    />
  )
}
