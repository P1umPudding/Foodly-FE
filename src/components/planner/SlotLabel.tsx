// A slot's name with its icon in the slot's colour before it (#845) and its rough time after it (#850). The icon only
// decorates; the row without a slot has none.
import { Lightbulb } from 'lucide-react'
import { cn } from '@postxl/ui-components'
import type { MealSlot } from '../../api/protocol'
import { slotTimeText, type SlotLook } from '../../planner/slots'
import { categoryColorVars } from '../../lib/categoryColor'
import { useTagIcon } from '../../hooks/useTagIcon'
import { TagSymbol } from '../TagText'

export function SlotLabel({
  name,
  look,
  suffix = '',
  className,
}: {
  name: string
  look: SlotLook | null
  /** After name and time, e.g. „ planen“. */
  suffix?: string
  className?: string
}) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
      {look && <SlotIcon look={look} />}
      <span className="min-w-0 break-words">
        {name}
        {/* The space outside the nowrap: in the week's narrow column the time goes to its own line. */}
        {look?.time && ' '}
        {look?.time && <span className="font-normal whitespace-nowrap tabular-nums">{slotTimeText(look.time)}</span>}
        {suffix}
      </span>
    </span>
  )
}

// Its box stays when the icon can't be shown, so the names keep their line. The colour sits on the symbol itself: a
// Select greys every svg without a text colour. `look` null: „Überlegungen“, neutral (#851).
export function SlotIcon({ look, className }: { look: Pick<MealSlot, 'icon' | 'color'> | null; className?: string }) {
  const box = cn('size-3.5 shrink-0', className)
  if (!look) return <Lightbulb aria-hidden data-testid="slot-icon" className={cn(box, 'text-muted-foreground')} />
  return <ColoredIcon look={look} className={box} />
}

function ColoredIcon({ look, className }: { look: Pick<MealSlot, 'icon' | 'color'>; className: string }) {
  const tag = { id: look.icon, name: '', icon: look.icon, svg: null }
  const src = useTagIcon(tag)
  return (
    <span
      aria-hidden
      data-testid="slot-icon"
      {...categoryColorVars({ color: look.color, colorLight: null, colorDark: null })}
      className={className}
    >
      {src && <TagSymbol tag={tag} src={src} alt="" className="block size-full text-cat-dot" />}
    </span>
  )
}
