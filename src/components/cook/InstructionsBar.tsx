// Above the instructions in cook mode (#894): „Schrittweise“ / „Ganze Anleitung“ and the size of the step text.
import { useRef } from 'react'
import { AArrowDown, AArrowUp } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { Segment } from '../list/Segment'
import { focusQuietly, skipQuietFocus } from '../../cook/quietFocus'
import { TEXT_SIZES, setTextSize, type CookView, type TextSize } from '../../cook/settings'

const VIEWS: { value: CookView; label: string }[] = [
  { value: 'steps', label: 'Schrittweise' },
  { value: 'all', label: 'Ganze Anleitung' },
]

export function InstructionsBar({
  view,
  onViewChange,
  textSize,
}: {
  view: CookView
  onViewChange: (view: CookView) => void
  textSize: TextSize
}) {
  const smallerRef = useRef<HTMLButtonElement>(null)
  const largerRef = useRef<HTMLButtonElement>(null)
  const smaller = TEXT_SIZES[textSize - 1]
  const larger = TEXT_SIZES[textSize + 1]

  const resize = (size: TextSize) => {
    // The button that reaches its end is disabled and would drop the focus to the page.
    if (size === TEXT_SIZES[0]) moveFocus(smallerRef.current, largerRef.current)
    if (size === TEXT_SIZES[TEXT_SIZES.length - 1]) moveFocus(largerRef.current, smallerRef.current)
    setTextSize(size)
  }

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-wrap items-center justify-between gap-2 px-10 py-2 lg:px-14 phone:px-4">
      {/* A mouse press takes no focus: on the switch ←/→ would move between its two options instead of paging. */}
      <div onMouseDown={(e) => e.preventDefault()}>
        <Segment
          aria-label="Ansicht der Anleitung"
          value={view}
          onChange={onViewChange}
          options={VIEWS}
          withLabels
          itemClassName="h-8 touch:h-10 phone:px-2"
        />
      </div>
      <div className="flex gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <TriggerButton
              ref={smallerRef}
              variant="ghost"
              size="icon"
              aria-label="Schrift verkleinern"
              disabled={smaller === undefined}
              onFocus={skipQuietFocus}
              onClick={() => resize(smaller)}
              className="touch:size-10"
            >
              <AArrowDown className="size-5" />
            </TriggerButton>
          </TooltipTrigger>
          <TooltipContent>Schrift verkleinern</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <TriggerButton
              ref={largerRef}
              variant="ghost"
              size="icon"
              aria-label="Schrift vergrößern"
              disabled={larger === undefined}
              onFocus={skipQuietFocus}
              onClick={() => resize(larger)}
              className="touch:size-10"
            >
              <AArrowUp className="size-5" />
            </TriggerButton>
          </TooltipTrigger>
          <TooltipContent>Schrift vergrößern</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}

function moveFocus(from: HTMLElement | null, to: HTMLElement | null) {
  if (document.activeElement === from) focusQuietly(to)
}
