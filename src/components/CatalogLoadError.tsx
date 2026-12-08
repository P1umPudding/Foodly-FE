// A catalog (tags, ingredients) that failed to load, where its options would be: what is missing and a retry.
// Not an ErrorState: it sits inside a filter popover or under a field, so no card and no alert role.
import { Button, cn } from '@postxl/ui-components'
import { RotateCcw } from 'lucide-react'

export function CatalogLoadError({
  text,
  onRetry,
  className,
}: {
  text: string
  onRetry: () => void
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-start gap-2 px-2 py-1', className)}>
      <p className="text-sm text-muted-foreground">{text}</p>
      <Button variant="outline" size="sm" className="touch:h-10" onClick={onRetry}>
        <RotateCcw aria-hidden />
        Erneut versuchen
      </Button>
    </div>
  )
}
