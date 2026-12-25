// „Ich / <Gruppe>“, one plan: that of a new entry („Einplanen“, #667), a copied week or a shopping list. The planner's
// own filter, which shows several plans, is PlanSelect. With more than one group the groups move into a menu,
// „Ich / Gruppe ▾“, which shows the chosen group's name.
import { cn } from '@postxl/ui-components'
import { ChevronDown } from 'lucide-react'
import type { Group } from '../../api/protocol'
import type { PlanTarget } from '../../planner/urlState'
import { SEG_ITEM, SEG_ITEM_ON, SEG_TRACK, Segment } from '../list/Segment'
import { ResponsiveMenu } from '../ResponsiveMenu'
import { TriggerButton } from '../TriggerButton'

type SegmentValue = 'me' | `group-${number}`

const toSegment = (plan: PlanTarget): SegmentValue => (typeof plan === 'number' ? `group-${plan}` : plan)
const fromSegment = (value: SegmentValue): PlanTarget => (value === 'me' ? value : Number(value.slice('group-'.length)))

export function PlanFilter({
  value,
  groups,
  onChange,
  label = 'Plan',
}: {
  value: PlanTarget
  groups: Group[]
  onChange: (plan: PlanTarget) => void
  /** The control's name; „Neue Liste“ (#823) picks whose list it is, not a plan. */
  label?: string
}) {
  const inMenu = groups.length > 1
  const options: { value: SegmentValue; label: string }[] = [
    { value: 'me', label: 'Ich' },
    ...(inMenu ? [] : groups.map((g) => ({ value: `group-${g.id}` as const, label: g.name }))),
  ]
  const chosenGroup = typeof value === 'number' ? groups.find((g) => g.id === value) : undefined

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segment
        aria-label={label}
        value={toSegment(value)}
        onChange={(v) => onChange(fromSegment(v))}
        withLabels
        itemClassName="h-8 touch:h-10"
        options={options}
      />
      {inMenu && (
        <div className={cn(SEG_TRACK, 'max-w-full')}>
          <ResponsiveMenu
            align="start"
            title="Gruppe wählen"
            trigger={
              <TriggerButton
                variant="bare"
                className={cn(
                  SEG_ITEM,
                  'flex h-8 max-w-full items-center gap-1 hover:text-foreground touch:h-10',
                  chosenGroup && SEG_ITEM_ON,
                )}
                aria-label={chosenGroup ? `Gruppe: ${chosenGroup.name}` : 'Gruppe wählen'}
              >
                <span className="truncate">{chosenGroup?.name ?? 'Gruppe'}</span>
                <ChevronDown aria-hidden className="size-4 shrink-0" />
              </TriggerButton>
            }
            items={groups.map((g) => ({
              key: String(g.id),
              label: g.name,
              state: 'radio' as const,
              checked: g.id === chosenGroup?.id,
              onSelect: () => onChange(g.id),
            }))}
          />
        </div>
      )}
    </div>
  )
}
