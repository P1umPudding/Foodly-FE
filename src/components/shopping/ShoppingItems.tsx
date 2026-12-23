// The items as a plain read-only list; #824 groups them by supermarket area and makes them tickable.
import { cn } from '@postxl/ui-components'
import type { ShoppingItem } from '../../api/protocol'
import { ROW_DIVIDER } from '../rowDivider'

const quantity = ({ amount, unit }: ShoppingItem) =>
  [amount?.toLocaleString('de-DE', { maximumFractionDigits: 3 }), unit].filter(Boolean).join(' ')

export function ShoppingItems({ items }: { items: ShoppingItem[] }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">Noch keine Artikel auf dieser Liste.</p>
  return (
    <ul aria-label="Artikel" className="flex flex-col">
      {items.map((item) => (
        <li key={item.id} className={cn(ROW_DIVIDER, 'flex items-baseline justify-between gap-3 px-3 py-2 text-sm')}>
          <span className={cn('min-w-0 wrap-anywhere', item.checked && 'text-muted-foreground line-through')}>
            {item.name}
            {item.checked && <span className="sr-only"> (erledigt)</span>}
          </span>
          <span className="shrink-0 text-muted-foreground tabular-nums">{quantity(item)}</span>
        </li>
      ))}
    </ul>
  )
}
