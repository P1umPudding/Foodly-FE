// „Link teilen“ in the recipe head (#513), for everyone who can open the recipe: the system share sheet on phones and
// in the app, the clipboard on the desktop (src/lib/shareLink.ts). Text button on the desktop, icon on the phone, like
// „Teilen“ next to it.
import { cn } from '@postxl/ui-components'
import { Link2 } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { TriggerButton } from '../TriggerButton'
import { recipeLink, shareLink } from '../../lib/shareLink'
import { HEADER_HIT } from '../shell/headerHit'

export const SHARE_LINK_LABEL = 'Link teilen'

export function ShareLinkButton({ recipeId, name }: { recipeId: number; name: string }) {
  const url = recipeLink(recipeId)
  // Only a native mock build has no web address to share.
  if (url === null) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <TriggerButton
          variant="ghost"
          size="sm"
          aria-label={SHARE_LINK_LABEL}
          onClick={() => void shareLink({ url, title: name })}
          className={cn(HEADER_HIT, 'gap-1.5 phone:size-10')}
        >
          <Link2 aria-hidden className="h-4 w-4" />
          <span className="phone:hidden">{SHARE_LINK_LABEL}</span>
        </TriggerButton>
      </TooltipTrigger>
      <TooltipContent>{SHARE_LINK_LABEL}</TooltipContent>
    </Tooltip>
  )
}
