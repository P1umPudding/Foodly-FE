// Marks a group entry in the planner (spec: `Users` icon, group name in the label). The icon has a tooltip on the
// desktop; on the phone the name stands as text in the entry's meta line.
import { Users } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip'

export function GroupMark({ name, asText = false }: { name: string | undefined; asText?: boolean }) {
  const label = name === undefined ? 'Gruppe' : `Gruppe ${name}`
  if (asText) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
        <Users aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{label}</span>
      </span>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={label} className="inline-flex shrink-0 text-muted-foreground">
          <Users aria-hidden className="size-3.5" />
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
