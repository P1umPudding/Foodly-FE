// Tags in recipe lists (Kolja, 16.12.2026, #686; the detail page keeps TagChip with names): a tag with a symbol is an
// 18 px square with its 12 px icon and the name as label and tooltip; any other tag an 18 px chip with its name. A
// symbol still loading keeps its empty square, so nothing jumps; one that fails reads as its name.
import { cn } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { useTagIconState } from '../../hooks/useTagIcon'
import { markTagIconBroken } from '../../api/assets'
import type { Tag, TagId } from '../../api/protocol'

const CHIP =
  'inline-flex h-[18px] shrink-0 items-center rounded-sm bg-tag text-[11px] font-medium text-muted-foreground'

export function ListTagChip({ id, tag }: { id: TagId; tag: Tag | undefined }) {
  if (tag?.svg) return <SymbolChip id={id} tag={tag} />
  return <TextChip name={id} />
}

function SymbolChip({ id, tag }: { id: TagId; tag: Tag }) {
  const src = useTagIconState(tag)
  if (src === null) return <TextChip name={id} />
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={id} data-testid="list-tag-symbol" className={cn(CHIP, 'w-[18px] justify-center')}>
          {src && <img src={src} alt="" onError={() => markTagIconBroken(tag)} className="size-3" />}
        </span>
      </TooltipTrigger>
      <TooltipContent>{id}</TooltipContent>
    </Tooltip>
  )
}

export function TextChip({ name, className }: { name: string; className?: string }) {
  return (
    <span data-testid="list-tag-text" className={cn(CHIP, 'whitespace-nowrap px-[5px]', className)}>
      {name}
    </span>
  )
}

export function MoreTags({ count }: { count: number }) {
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center rounded-full bg-tag px-[5px] text-[11px] font-bold tabular-nums text-muted-foreground">
      {/* Text for screen readers, not aria-label: ARIA doesn't name a plain span. */}
      <span aria-hidden>+{count}</span>
      <span className="sr-only">{count} weitere Tags</span>
    </span>
  )
}
