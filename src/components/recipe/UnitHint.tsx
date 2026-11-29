// An ingredient unit that has a glossary entry (#350): dotted underline, the long form in a tooltip. Radix tooltips
// only open on hover and focus, so a tap opens it too (touch has neither); it closes on an outside tap, Escape or blur.
import { useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@postxl/ui-components'
import { TagText } from '../TagText'
import { TriggerButton } from '../TriggerButton'
import { findAbbreviation } from '../../glossary/units'

export function UnitHint({ unit }: { unit: string }) {
  const [open, setOpen] = useState(false)
  const entry = findAbbreviation(unit)
  if (!entry) return <TagText value={unit} />

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <TriggerButton
          variant="bare"
          aria-label={`${unit}: ${entry.long}`}
          // Open only: Radix already closes an open tooltip on pointerdown, so toggling here would reopen it.
          // preventDefault keeps the trigger's own click handler from closing it right away.
          onClick={(e) => {
            e.preventDefault()
            setOpen(true)
          }}
          className="cursor-help rounded-sm underline decoration-dotted underline-offset-2"
        >
          {unit}
        </TriggerButton>
      </TooltipTrigger>
      <TooltipContent>{entry.long}</TooltipContent>
    </Tooltip>
  )
}
