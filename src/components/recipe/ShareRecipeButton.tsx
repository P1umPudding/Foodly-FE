// „Teilen“ in the recipe head (#480), for every role (#600; the dialog knows what each may do). Text button on the desktop, icon
// on the phone. Offline it stays visible but does nothing and says why. The dialog loads on first use.
import { Suspense, lazy, useId, useRef, useState } from 'react'
import { Share2 } from 'lucide-react'
import { cn } from '@postxl/ui-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { useOffline } from '../../hooks/useOffline'
import type { Recipe, RecipeMembers } from '../../api/protocol'
import { HEADER_HIT } from '../shell/headerHit'

// Same sentence as SHARE_OFFLINE_HINT in the dialog; repeated so the button doesn't pull the lazy dialog in.
const OFFLINE_HINT = 'Teilen geht nur online.'

const ShareRecipeDialog = lazy(() => import('./ShareRecipeDialog').then((m) => ({ default: m.ShareRecipeDialog })))

export function ShareRecipeButton({
  recipe,
  onSaved,
  onTransferred,
  onClosed,
}: {
  recipe: Recipe
  onSaved: (members: RecipeMembers) => void
  onTransferred: (recipe: Recipe) => void
  onClosed?: () => void
}) {
  const offline = useOffline()
  const hintId = useId()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  // A fresh dialog per opening, so it starts from the recipe's current lists.
  const [opening, setOpening] = useState(0)

  const onClick = () => {
    if (offline) return
    setOpening((n) => n + 1)
    setOpen(true)
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <TriggerButton
            ref={button}
            variant="ghost"
            size="sm"
            aria-label="Teilen"
            aria-disabled={offline || undefined}
            aria-describedby={offline ? hintId : undefined}
            onClick={onClick}
            className={cn(HEADER_HIT, 'gap-1.5 phone:size-10', offline && 'cursor-not-allowed opacity-50')}
          >
            <Share2 className="h-4 w-4" />
            <span className="phone:hidden">Teilen</span>
          </TriggerButton>
        </TooltipTrigger>
        <TooltipContent>{offline ? OFFLINE_HINT : 'Teilen'}</TooltipContent>
      </Tooltip>
      {offline && (
        <span id={hintId} className="sr-only">
          {OFFLINE_HINT}
        </span>
      )}
      {opening > 0 && (
        <Suspense fallback={null}>
          <ShareRecipeDialog
            key={opening}
            open={open}
            onClose={() => {
              setOpen(false)
              onClosed?.()
            }}
            recipe={recipe}
            onSaved={onSaved}
            onTransferred={onTransferred}
            // No Radix trigger to fall back on: focus goes back to „Teilen“ by hand.
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              button.current?.focus()
            }}
          />
        </Suspense>
      )}
    </>
  )
}
