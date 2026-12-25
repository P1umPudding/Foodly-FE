// „Nur für dich sichtbar“ on a recipe in an own shared category that the owner can't pass on (#885). The category page
// explains it above the list.
import { EyeOff } from 'lucide-react'
import { cn } from '@postxl/ui-components'

export function PrivateMark({ iconOnly = false, className }: { iconOnly?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground', className)}>
      <EyeOff aria-hidden className="size-3.5" />
      <span className={cn(iconOnly && 'sr-only')}>Nur für dich sichtbar</span>
    </span>
  )
}
