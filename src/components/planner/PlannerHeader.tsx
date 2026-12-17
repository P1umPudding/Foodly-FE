// The planner's head (spec Phase 10, designer 16.12.): „Heute“, ‹ ›, the period's title, and the Woche/Monat segment on
// the right; on the phone the segment spans the full width below the row. The week has „⋯“ with „Woche kopieren …“
// (#670).
import { useId, useRef, type ReactNode, type RefObject } from 'react'
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@postxl/ui-components'
import { ChevronLeft, ChevronRight, Copy, MoreHorizontal } from 'lucide-react'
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
        <h2 className="ml-1 min-w-0 text-lg font-semibold tabular-nums" aria-live="polite">
          {title}
        </h2>
        {desktop && (
          <div className="ml-auto flex items-center gap-2">
            {menu}
            {segment(false)}
          </div>
        )}
      </div>
      {/* On the phone ⋯ sits beside the segment: next to the title it would wrap „28. Dez. – 3. Jan.“ at 360 px. */}
      {!desktop && (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">{segment(true)}</div>
          {menu}
        </div>
      )}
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
  const openingDialog = useRef(false)
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        {/* Menu trigger outside: postxl's DropdownMenuTrigger doesn't forward refs (see RecipeDetail). */}
        <DropdownMenuTrigger asChild>
          <TooltipTrigger asChild>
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
          </TooltipTrigger>
        </DropdownMenuTrigger>
        <TooltipContent>Weitere Aktionen</TooltipContent>
      </Tooltip>
      {/* The dialog takes focus itself (and gives it back to ⋯); only a plain close (Escape) returns it here. */}
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(e) => {
          if (openingDialog.current) e.preventDefault()
          openingDialog.current = false
        }}
      >
        {/* aria-disabled, not disabled: a disabled entry is skipped by the keyboard, so its hint would never be read. */}
        <DropdownMenuItem
          className="gap-2 aria-disabled:opacity-50 touch:min-h-10"
          aria-disabled={offline || undefined}
          aria-describedby={offline ? offlineHintId : undefined}
          onSelect={() => {
            if (offline) return
            openingDialog.current = true
            onCopyWeek()
          }}
        >
          <Copy aria-hidden className="size-4" />
          Woche kopieren …
        </DropdownMenuItem>
        {offline && (
          <p id={offlineHintId} className="px-2 py-1.5 text-xs text-muted-foreground">
            Kopieren ist offline nicht möglich.
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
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
