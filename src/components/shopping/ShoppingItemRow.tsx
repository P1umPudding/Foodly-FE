// One item: the whole row ticks it, the pencil opens it.
import { useId } from 'react'
import { Checkbox, Label, cn } from '@postxl/ui-components'
import { Pencil } from 'lucide-react'
import type { ShoppingItem, UserId } from '../../api/protocol'
import { useUser } from '../../catalog/CatalogProvider'
import { itemQuantity, sourceNames, type ShareRow } from '../../shopping/items'
import { ROW_DIVIDER } from '../rowDivider'
import { TagText } from '../TagText'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'

export function ShoppingItemRow({
  item,
  share,
  shared,
  offline,
  canTick,
  tickHintId,
  onToggle,
  onEdit,
}: {
  item: ShoppingItem
  /** In a recipe's section: its share instead of the item's amount, and no „für …“. */
  share?: ShareRow
  /** A group's list: a ticked item says who ticked it. */
  shared: boolean
  offline: boolean
  canTick: boolean
  /** The text that says why ticking is off. */
  tickHintId: string | undefined
  onToggle: () => void
  onEdit: () => void
}) {
  const id = useId()
  const quantity = share ? share.quantity : itemQuantity(item)
  const names = share ? [] : sourceNames(item)
  return (
    <li className={cn(ROW_DIVIDER, 'flex items-center gap-3 rounded-md pl-3 hover:bg-muted')}>
      <Checkbox
        id={id}
        data-item={item.id}
        checked={item.checked}
        onChange={onToggle}
        disabled={!canTick}
        checkIcon="check"
        aria-label={item.name}
        aria-describedby={!canTick && tickHintId ? `${id}-details ${tickHintId}` : `${id}-details`}
        className="relative z-10 shrink-0 gap-0"
      />
      {/* after: spreads the label over the row, so a tap beside the text ticks too. */}
      <Label
        htmlFor={id}
        className="static flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5 text-sm leading-snug font-normal after:absolute after:inset-0"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn('wrap-anywhere', item.checked && 'text-muted-foreground line-through')}>{item.name}</span>
          <span id={`${id}-details`} className="flex flex-col text-xs wrap-anywhere text-muted-foreground">
            {quantity && <span className="sr-only">{quantity}</span>}
            {share?.total && <span className="tabular-nums">insgesamt {share.total}</span>}
            {names.length > 0 && (
              <span>
                für <TagText value={names.join(', ')} />
              </span>
            )}
            {item.note && <span>{item.note}</span>}
            {shared && item.checked && item.checkedBy !== null && <CheckedBy userId={item.checkedBy} />}
          </span>
        </span>
        {quantity && (
          <span aria-hidden className="shrink-0 text-muted-foreground tabular-nums">
            {quantity}
          </span>
        )}
      </Label>
      <Tooltip>
        <TooltipTrigger asChild>
          <TriggerButton
            variant="ghost"
            size="iconSm"
            data-edit-item={item.id}
            aria-label={`„${item.name}“ bearbeiten`}
            disabled={offline}
            className="relative z-10 shrink-0 text-muted-foreground touch:size-11"
            onClick={onEdit}
          >
            <Pencil aria-hidden className="size-4" />
          </TriggerButton>
        </TooltipTrigger>
        <TooltipContent>Bearbeiten</TooltipContent>
      </Tooltip>
    </li>
  )
}

function CheckedBy({ userId }: { userId: UserId }) {
  const user = useUser(userId)
  return user ? <span>abgehakt von {user.name}</span> : null
}
