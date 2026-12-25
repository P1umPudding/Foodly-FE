// The planner's filter „Alle / Ich / <Gruppe>“ (#900): „Ich“ and every group switch on and off on their own, „Alle“
// resets them. With more than one group the groups move into a menu with ticks, which stays open while choosing. Looks
// like PlanFilter, which picks exactly one plan.
import { cn, ToggleGroup } from '@postxl/ui-components'
import { ChevronDown } from 'lucide-react'
import type { Group } from '../../api/protocol'
import { togglePlan, type PlanSelection, type PlanTarget } from '../../planner/urlState'
import { FocusToggleGroupItem } from '../list/FocusToggleGroupItem'
import { SEG_ITEM, SEG_ITEM_ON, SEG_ITEM_STATE, SEG_TRACK } from '../list/Segment'
import { ResponsiveMenu } from '../ResponsiveMenu'
import { TriggerButton } from '../TriggerButton'

export function PlanSelect({
  value,
  groups,
  onChange,
}: {
  value: PlanSelection
  groups: Group[]
  onChange: (plans: PlanSelection) => void
}) {
  const inMenu = groups.length > 1
  const isOn = (plan: 'all' | PlanTarget) =>
    plan === 'all' ? value === 'all' : value !== 'all' && value.includes(plan)
  const choose = (plan: 'all' | PlanTarget) => onChange(plan === 'all' ? 'all' : togglePlan(value, plan))
  const options: { plan: 'all' | PlanTarget; label: string }[] = [
    { plan: 'all', label: 'Alle' },
    { plan: 'me', label: 'Ich' },
    ...(inMenu ? [] : groups.map((g) => ({ plan: g.id, label: g.name }))),
  ]
  const on = options.filter((o) => isOn(o.plan)).map((o) => String(o.plan))
  const chosen = groups.filter((g) => isOn(g.id))
  const names = chosen.map((g) => g.name).join(', ')

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ToggleGroup
        type="multiple"
        aria-label="Pläne"
        value={on}
        // Radix answers with the new list; which one was tapped decides („Alle“ on top of „Ich“ is not a sum).
        onValueChange={(next) => {
          const tapped = options.find(({ plan }) => next.includes(String(plan)) !== on.includes(String(plan)))
          if (tapped) choose(tapped.plan)
        }}
        className={cn(SEG_TRACK, 'max-w-full')}
      >
        {options.map(({ plan, label }) => (
          <FocusToggleGroupItem
            key={plan}
            value={String(plan)}
            className={cn(
              SEG_ITEM,
              SEG_ITEM_STATE,
              isOn(plan) && cn(SEG_ITEM_ON, 'hover:bg-card'),
              typeof plan === 'number' ? 'min-w-10 shrink' : 'shrink-0',
              'h-8 touch:h-10',
            )}
          >
            <span className="truncate">{label}</span>
          </FocusToggleGroupItem>
        ))}
      </ToggleGroup>
      {inMenu && (
        <div className={cn(SEG_TRACK, 'max-w-full')}>
          <ResponsiveMenu
            align="start"
            title="Gruppen wählen"
            className="max-w-[min(20rem,calc(100vw-2rem))] wrap-anywhere"
            trigger={
              <TriggerButton
                variant="bare"
                className={cn(
                  SEG_ITEM,
                  'flex h-8 max-w-full items-center gap-1 hover:text-foreground touch:h-10',
                  chosen.length > 0 && SEG_ITEM_ON,
                )}
                aria-label={
                  chosen.length === 0
                    ? 'Gruppe wählen'
                    : chosen.length === 1
                      ? `Gruppe: ${names}`
                      : `${chosen.length} Gruppen: ${names}`
                }
              >
                <span className="truncate">
                  {chosen.length === 0 ? 'Gruppe' : chosen.length === 1 ? names : `${chosen.length} Gruppen`}
                </span>
                <ChevronDown aria-hidden className="size-4 shrink-0" />
              </TriggerButton>
            }
            items={groups.map((g) => ({
              key: String(g.id),
              label: g.name,
              state: 'check' as const,
              checked: isOn(g.id),
              onSelect: () => choose(g.id),
            }))}
          />
        </div>
      )}
    </div>
  )
}
