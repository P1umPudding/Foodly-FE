// An ingredient unit that has a glossary entry (#350): dotted underline, the long form in a tooltip. Radix tooltips
// only open on hover and focus, so a tap toggles it too (touch has neither); it also closes on an outside tap, Escape
// or blur.
import { useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@postxl/ui-components'
import { TagText } from '../TagText'
import { TriggerButton } from '../TriggerButton'
import { findAbbreviation, normalizeUnit } from '../../glossary/units'

export function UnitHint({ unit }: { unit: string }) {
  const [open, setOpen] = useState(false)
  // Radix closes an open tooltip on pointerdown, before the click: remember the state the tap started from.
  const openAtPress = useRef(false)
  const entry = findAbbreviation(unit)
  // Already written out ("Prise"): a tooltip would only repeat it.
  if (!entry || normalizeUnit(unit) === normalizeUnit(entry.long)) return <TagText value={unit} />

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <TriggerButton
          variant="bare"
          aria-label={`${unit}: ${entry.long}`}
          onPointerDown={() => {
            openAtPress.current = open
          }}
          onKeyDown={() => {
            openAtPress.current = open
          }}
          // preventDefault keeps the trigger's own click handler from closing the tooltip right away.
          onClick={(e) => {
            e.preventDefault()
            setOpen(!openAtPress.current)
            openAtPress.current = false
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
