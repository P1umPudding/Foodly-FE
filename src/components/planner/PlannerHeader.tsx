// The planner's head as in the design concept (#861): the Woche/Monat segment and „Heute“ on the left, ‹ period › and
// the week's „⋯“ with „Woche kopieren …“ (#670) on the right; on the phone ‹ period › has a row of its own below.
import { useId, type ReactNode, type RefObject } from 'react'
import { Button } from '@postxl/ui-components'
import { ChevronLeft, ChevronRight, Copy, MoreHorizontal } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { ResponsiveMenu } from '../ResponsiveMenu'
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
  weekMenu,
  offline,
  menuRef,
}: {
  title: string
  view: PlannerView
  onViewChange: (view: PlannerView) => void
  onToday: () => void
  onPrevious: () => void
  onNext: () => void
  /** The week view's ⋯ with „Woche kopieren …“, usable once the week has loaded (the copy needs its entries). */
  weekMenu?: { onCopyWeek: () => void; ready: boolean }
  offline: boolean
  menuRef: RefObject<HTMLButtonElement>
}) {
  const desktop = useIsDesktop()
  const [previous, next] = view === 'month' ? ['Voriger Monat', 'Nächster Monat'] : ['Vorige Woche', 'Nächste Woche']
  const menu = weekMenu && <WeekMenu {...weekMenu} offline={offline} menuRef={menuRef} />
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

  const todayButton = (
    <Button variant="outline" size="sm" className="touch:h-10" onClick={onToday}>
      Heute
    </Button>
  )
  const period = (
    <div className="flex items-center gap-1">
      <StepButton label={previous} onClick={onPrevious}>
        <ChevronLeft aria-hidden className="size-4" />
      </StepButton>
      {/* A fixed least width: ‹ › stay under the pointer while stepping through periods. */}
      <h2 className="min-w-44 flex-1 text-center text-base font-semibold tabular-nums phone:min-w-0" aria-live="polite">
        {title}
      </h2>
      <StepButton label={next} onClick={onNext}>
        <ChevronRight aria-hidden className="size-4" />
      </StepButton>
    </div>
  )

  if (desktop) {
    return (
      <div className="flex items-center gap-2">
        {segment(false)}
        {todayButton}
        <div className="ml-auto flex min-w-0 items-center gap-2">
          {period}
          {menu}
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">{segment(true)}</div>
        {todayButton}
        {menu}
      </div>
      {period}
    </div>
  )
}

function WeekMenu({
  onCopyWeek,
  ready,
  offline,
  menuRef,
}: {
  onCopyWeek: () => void
  ready: boolean
  offline: boolean
  menuRef: RefObject<HTMLButtonElement>
}) {
  const offlineHintId = useId()
  return (
    <ResponsiveMenu
      title="Weitere Aktionen"
      tooltip="Weitere Aktionen"
      trigger={
        <TriggerButton
          ref={menuRef}
          variant="ghost"
          size="iconSm"
          className="touch:size-10"
          aria-label="Weitere Aktionen"
          // Stays in place while a week loads, so stepping through weeks doesn't make it come and go.
          disabled={!ready}
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </TriggerButton>
      }
      items={[
        {
          label: 'Woche kopieren …',
          icon: Copy,
          blocked: offline,
          describedBy: offline ? offlineHintId : undefined,
          onSelect: onCopyWeek,
          // The dialog takes the focus itself and gives it back to ⋯.
          focus: 'self',
        },
      ]}
      note={
        offline && (
          <p id={offlineHintId} className="px-2 py-1.5 text-xs text-muted-foreground">
            Kopieren ist offline nicht möglich.
          </p>
        )
      }
    />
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
