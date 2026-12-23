// „Alle / Ich / <Gruppe>“ under the planner's head. With more than one group the groups move into a menu,
// „Alle / Ich / Gruppe ▾“, which shows the chosen group's name. The filter works in the FE (urlState.filterEntries).
// Without „Alle“ (`withAll={false}`) it picks the plan of a new entry („Einplanen“, #667).
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@postxl/ui-components'
import { ChevronDown } from 'lucide-react'
import type { Group } from '../../api/protocol'
import type { PlanFilter as PlanFilterValue } from '../../planner/urlState'
import { SEG_ITEM, SEG_ITEM_ON, SEG_TRACK, Segment } from '../list/Segment'
import { TriggerButton } from '../TriggerButton'

type SegmentValue = 'all' | 'me' | `group-${number}`

const toSegment = (plan: PlanFilterValue): SegmentValue => (typeof plan === 'number' ? `group-${plan}` : plan)
const fromSegment = (value: SegmentValue): PlanFilterValue =>
  value === 'all' || value === 'me' ? value : Number(value.slice('group-'.length))

export function PlanFilter({
  value,
  groups,
  onChange,
  withAll = true,
  label = 'Plan',
}: {
  value: PlanFilterValue
  groups: Group[]
  onChange: (plan: PlanFilterValue) => void
  withAll?: boolean
  /** The control's name; „Neue Liste“ (#823) picks whose list it is, not a plan. */
  label?: string
}) {
  const inMenu = groups.length > 1
  const options: { value: SegmentValue; label: string }[] = [
    ...(withAll ? [{ value: 'all' as const, label: 'Alle' }] : []),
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
        <div className={SEG_TRACK}>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <TriggerButton
                variant="bare"
                className={cn(
                  SEG_ITEM,
                  'flex h-8 items-center gap-1 hover:text-foreground touch:h-10',
                  chosenGroup && SEG_ITEM_ON,
                )}
                aria-label={chosenGroup ? `Gruppe: ${chosenGroup.name}` : 'Gruppe wählen'}
              >
                {chosenGroup?.name ?? 'Gruppe'}
                <ChevronDown aria-hidden className="size-4" />
              </TriggerButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuRadioGroup
                value={chosenGroup ? String(chosenGroup.id) : ''}
                onValueChange={(id) => onChange(Number(id))}
              >
                {groups.map((g) => (
                  <DropdownMenuRadioItem key={g.id} value={String(g.id)} className="touch:min-h-10">
                    {g.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  )
}
