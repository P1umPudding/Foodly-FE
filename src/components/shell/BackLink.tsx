// The header's „Zurück“ (app shell, and the Datenschutz page outside it, #623).
import type { MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { buttonVariants, cn } from '@postxl/ui-components'
import { ChevronLeft } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'
import { useHasAppHistory } from '../../hooks/useHasAppHistory'
import { HEADER_HIT } from './headerHit'

// Back like the browser when an in-app entry lies behind (the list keeps its search, filters and scroll, no entry
// piles up); otherwise (direct link, reload) the plain link to `to` applies.
export function BackLink({ to }: { to: string }) {
  const navigate = useNavigate()
  const hasAppHistory = useHasAppHistory()
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    if (!hasAppHistory()) return
    e.preventDefault()
    void navigate(-1)
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* A Link styled via buttonVariants: the postxl Button would drop the tooltip's ref. */}
        <Link
          to={to}
          onClick={onClick}
          aria-label="Zurück"
          className={cn(
            buttonVariants({ variant: 'ghost', size: 'icon' }),
            '-ml-2 shrink-0 phone:size-10 touch:size-10',
            HEADER_HIT,
          )}
        >
          <ChevronLeft className="size-5" />
        </Link>
      </TooltipTrigger>
      <TooltipContent>Zurück</TooltipContent>
    </Tooltip>
  )
}
