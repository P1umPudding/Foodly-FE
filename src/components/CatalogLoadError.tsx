// A catalog (tags, ingredients) that failed to load, where its options would be: what is missing and a retry.
// Not an ErrorState: it sits inside a filter popover or under a field, so no card and no alert role.
import type { MouseEvent } from 'react'
import { Button, cn } from '@postxl/ui-components'
import { RotateCcw } from 'lucide-react'

export function CatalogLoadError({
  text,
  onRetry,
  className,
}: {
  text: string
  // Without one there is nothing to retry, so no button.
  onRetry?: () => void
  className?: string
}) {
  const retry = (e: MouseEvent<HTMLButtonElement>) => {
    const panel = e.currentTarget.closest<HTMLElement>('[role=dialog]')
    const hadFocus = document.activeElement === e.currentTarget
    onRetry?.()
    // The retry swaps this button for a loading state: in a filter panel, keep the keyboard there instead of
    // losing focus to <body> (as FilterButton's reset does). onRetry may have moved focus itself (TagPicker).
    if (hadFocus && document.activeElement === e.currentTarget) panel?.focus()
  }
  return (
    <div className={cn('flex flex-col items-start gap-2 px-2 py-1', className)}>
      <p className="text-sm text-muted-foreground">{text}</p>
      {onRetry && (
        <Button variant="outline" size="sm" className="touch:h-10" onClick={retry}>
          <RotateCcw aria-hidden />
          Erneut versuchen
        </Button>
      )}
    </div>
  )
}
