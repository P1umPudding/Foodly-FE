// The planner's head (spec Phase 10, designer 16.12.): „Heute“, ‹ ›, the period's title, and the Woche/Monat segment on
// the right; on the phone the segment spans the full width below the row.
import type { ReactNode } from 'react'
import { Button } from '@postxl/ui-components'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { Segment } from '../list/Segment'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import type { PlannerView } from '../../planner/urlState'

export function PlannerHeader({
  title,
  view,
  onViewChange,
  onToday,
  onPrevious,
  onNext,
}: {
  title: string
  view: PlannerView
  onViewChange: (view: PlannerView) => void
  onToday: () => void
  onPrevious: () => void
  onNext: () => void
}) {
  const desktop = useIsDesktop()
  const [previous, next] = view === 'month' ? ['Voriger Monat', 'Nächster Monat'] : ['Vorige Woche', 'Nächste Woche']
  const segment = (full: boolean) => (
    <Segment
      aria-label="Ansicht"
      value={view}
      onChange={onViewChange}
      withLabels
      full={full}
      itemClassName={full ? 'h-10' : 'h-8'}
      options={[
        { value: 'week', label: 'Woche' },
        { value: 'month', label: 'Monat' },
      ]}
    />
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" className="touch:h-10" onClick={onToday}>
          Heute
        </Button>
        <StepButton label={previous} onClick={onPrevious}>
          <ChevronLeft aria-hidden className="size-4" />
        </StepButton>
        <StepButton label={next} onClick={onNext}>
          <ChevronRight aria-hidden className="size-4" />
        </StepButton>
        <h2 className="ml-1 text-lg font-semibold tabular-nums" aria-live="polite">
          {title}
        </h2>
        {desktop && <div className="ml-auto">{segment(false)}</div>}
      </div>
      {!desktop && segment(true)}
    </div>
  )
}

function StepButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <TriggerButton variant="ghost" size="iconSm" className="touch:size-10" aria-label={label} onClick={onClick}>
          {children}
        </TriggerButton>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
