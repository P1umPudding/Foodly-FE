// The planner's head as in the design concept (#861): the Woche/Monat segment and „Heute“ on the left, ‹ period › and
// „⋯“ with „Woche kopieren …“ (#670, week only) and „Slots verwalten …“ (#848) on the right; on the phone ‹ period › has a row of its own below.
import { useId, type ReactNode, type RefObject } from 'react'
import { Button, cn } from '@postxl/ui-components'
import { ChevronLeft, ChevronRight, Copy, MoreHorizontal, Rows3, ShoppingCart } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { ResponsiveMenu } from '../ResponsiveMenu'
import { TriggerButton } from '../TriggerButton'
import { Segment } from '../list/Segment'
import { useIsDesktop, useIsWideDesktop } from '../../hooks/useIsDesktop'
import type { PlannerView } from '../../planner/urlState'

export function PlannerHeader({
  title,
  view,
  onViewChange,
  onToday,
  onPrevious,
  onNext,
  weekMenu,
  onManageSlots,
  shopping,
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
  onManageSlots: () => void
  /** The week view's „Einkaufsliste erstellen“ (#862). */
  shopping?: { onOpen: () => void; ready: boolean; buttonRef: RefObject<HTMLButtonElement> }
  offline: boolean
  menuRef: RefObject<HTMLButtonElement>
}) {
  const desktop = useIsDesktop()
  const [previous, next] = view === 'month' ? ['Voriger Monat', 'Nächster Monat'] : ['Vorige Woche', 'Nächste Woche']
  const menu = <MoreMenu week={weekMenu} onManageSlots={onManageSlots} offline={offline} menuRef={menuRef} />
  const shoppingHintId = useId()
  const shoppingButton = shopping && (
    <ShoppingButton {...shopping} offlineHintId={offline ? shoppingHintId : undefined} />
  )
  const shoppingHint = shopping && offline && (
    <p id={shoppingHintId} className="text-xs text-muted-foreground">
      Eine Einkaufsliste erstellen ist offline nicht möglich.
    </p>
  )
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
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <StepButton label={previous} onClick={onPrevious}>
        <ChevronLeft aria-hidden className="size-4" />
      </StepButton>
      {/* A fixed least width: ‹ › stay under the pointer while stepping through periods. */}
      <h2
        className="min-w-44 flex-1 text-center text-base font-semibold tabular-nums touch:min-w-40 phone:min-w-0"
        aria-live="polite"
      >
        {title}
      </h2>
      <StepButton label={next} onClick={onNext}>
        <ChevronRight aria-hidden className="size-4" />
      </StepButton>
    </div>
  )

  if (desktop) {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="flex w-full items-center gap-2">
          {segment(false)}
          {todayButton}
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {period}
            {shoppingButton}
            {menu}
          </div>
        </div>
        {shoppingHint}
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
      <div className="flex items-center gap-2">
        {period}
        {shoppingButton}
      </div>
      {shoppingHint}
    </div>
  )
}

// Icon only on the phone and beside a narrow week, where the text would wrap the row.
function ShoppingButton({
  onOpen,
  ready,
  buttonRef,
  offlineHintId,
}: {
  onOpen: () => void
  ready: boolean
  buttonRef: RefObject<HTMLButtonElement>
  offlineHintId: string | undefined
}) {
  const wide = useIsWideDesktop()
  const label = 'Einkaufsliste erstellen'
  const button = (
    <TriggerButton
      ref={buttonRef}
      variant="outline"
      size={wide ? 'sm' : 'iconSm'}
      aria-label={wide ? undefined : label}
      disabled={!ready}
      // aria-disabled offline, not disabled: the hint stays readable for the keyboard.
      aria-disabled={offlineHintId !== undefined || undefined}
      {...(offlineHintId && { 'aria-describedby': offlineHintId })}
      className={cn(
        'shrink-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
        wide ? 'gap-1.5 touch:h-10' : 'touch:size-10',
      )}
      onClick={() => {
        if (!offlineHintId) onOpen()
      }}
    >
      <ShoppingCart aria-hidden className="size-4" />
      {wide && label}
    </TriggerButton>
  )
  if (wide) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function MoreMenu({
  week,
  onManageSlots,
  offline,
  menuRef,
}: {
  week: { onCopyWeek: () => void; ready: boolean } | undefined
  onManageSlots: () => void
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
          disabled={week && !week.ready}
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </TriggerButton>
      }
      items={[
        // The dialogs take the focus themselves and give it back to ⋯.
        ...(week
          ? [
              {
                label: 'Woche kopieren …',
                icon: Copy,
                blocked: offline,
                describedBy: offline ? offlineHintId : undefined,
                onSelect: week.onCopyWeek,
                focus: 'self' as const,
              },
            ]
          : []),
        {
          label: 'Slots verwalten …',
          icon: Rows3,
          blocked: offline,
          describedBy: offline ? offlineHintId : undefined,
          onSelect: onManageSlots,
          focus: 'self',
        },
      ]}
      note={
        offline && (
          <p id={offlineHintId} className="px-2 py-1.5 text-xs text-muted-foreground">
            {week ? 'Kopieren und Slots verwalten' : 'Slots verwalten'} ist offline nicht möglich.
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
