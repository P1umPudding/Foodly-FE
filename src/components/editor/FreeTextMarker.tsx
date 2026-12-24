// Marks an ingredient row that is only free text, not linked to the catalog (#606). One marker for the desktop row, the
// phone's reading row and its sheet. With `onActivate` it is a button that opens the suggestions, else a plain symbol
// (the reading row is one button already). The tooltip never opens on touch; the phone sheet writes the text out.
import { CircleAlert } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import type { DraftIngredient } from '../../editor/draft'

export const FREE_TEXT_HINT = 'Nicht im Katalog – zählt nicht für Nährwerte'

export const isFreeText = (line: Pick<DraftIngredient, 'ingredient' | 'text'>) =>
  line.ingredient === null && line.text.trim() !== ''

export function FreeTextMarker({ onActivate, tooltip = false }: { onActivate?: () => void; tooltip?: boolean }) {
  if (!onActivate)
    return (
      <CircleAlert
        role="img"
        aria-label={FREE_TEXT_HINT}
        className="inline-block size-4 shrink-0 align-[-0.2em] text-muted-foreground"
      />
    )
  const button = (
    <TriggerButton
      variant="ghost"
      size="icon"
      aria-label={FREE_TEXT_HINT}
      className="relative size-6 text-muted-foreground touch:after:absolute touch:after:-inset-2"
      // The field keeps the focus if it has it: a blur would commit what is typed and close the list.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onActivate}
    >
      <CircleAlert aria-hidden className="size-4" />
    </TriggerButton>
  )
  if (!tooltip) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{FREE_TEXT_HINT}</TooltipContent>
    </Tooltip>
  )
}
