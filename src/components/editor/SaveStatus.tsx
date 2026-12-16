import { Button } from '@postxl/ui-components'
import { AlertTriangle, CircleCheck, Loader2, RotateCw } from 'lucide-react'
import type { SaveStatus } from '../../editor/useAutosave'

// Sits in the shell header next to "Fertig" (mockup `.saved`). Icon and text show on the phone too (#536): a bare check
// mark isn't understood. The status never wraps or shrinks; when space runs short the header title truncates instead.
// On the phone the retry stays an icon button and the error text is short, so the row doesn't overflow.
export function SaveStatusIndicator({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  if (status.state === 'error') {
    return (
      // role="alert": a failed save (e.g. after "Fertig") must reach screen readers too.
      <span role="alert" className="flex shrink-0 items-center gap-2 text-sm whitespace-nowrap text-destructive">
        <AlertTriangle className="size-4 shrink-0" />
        {/* The full text doesn't fit next to retry, "Fertig" and the timer on a phone (~390 px needed even without the
            title), so the phone shows a short label; screen readers still hear the full one. */}
        <span className="phone:sr-only">Nicht gespeichert</span>
        <span aria-hidden="true" className="hidden phone:inline">
          Fehler
        </span>
        <Button
          variant="outline"
          size="sm"
          aria-label="Erneut versuchen"
          onClick={onRetry}
          className="touch:h-10 phone:size-10 phone:px-0"
        >
          <RotateCw className="hidden size-4 phone:inline" />
          <span className="phone:hidden">Erneut versuchen</span>
        </Button>
      </span>
    )
  }
  if (status.state === 'saving') {
    return (
      <span className="flex shrink-0 items-center gap-1.5 text-sm whitespace-nowrap text-muted-foreground">
        <Loader2 className="size-4 shrink-0 animate-spin" />
        <span>Speichert …</span>
      </span>
    )
  }
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-sm whitespace-nowrap text-muted-foreground">
      <CircleCheck className="size-4 shrink-0" />
      <span>Gespeichert</span>
    </span>
  )
}
