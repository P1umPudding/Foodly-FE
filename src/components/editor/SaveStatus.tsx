import { Button, cn } from '@postxl/ui-components'
import { AlertTriangle, CircleCheck, Loader2, RotateCw } from 'lucide-react'
import type { SaveStatus } from '../../editor/useAutosave'
import { HEADER_HIT } from '../shell/headerHit'

// Sits in the shell header next to "Fertig" (mockup `.saved`). Icon and text show on the phone too (#536): a bare check
// mark isn't understood. There the status never wraps or shrinks; the header title truncates instead. The full error
// text doesn't fit beside retry, "Fertig" and the timer (~390 px even without the title), so the phone shows "Fehler"
// and screen readers keep "Nicht gespeichert"; retry stays an icon button.
export function SaveStatusIndicator({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  if (status.state === 'error') {
    return (
      // role="alert": a failed save (e.g. after "Fertig") must reach screen readers too.
      <span
        role="alert"
        className="flex items-center gap-2 text-sm text-destructive phone:shrink-0 phone:whitespace-nowrap"
      >
        <AlertTriangle className="size-4 shrink-0" />
        <span className="phone:sr-only">Nicht gespeichert</span>
        <span aria-hidden="true" className="hidden phone:inline">
          Fehler
        </span>
        <Button
          variant="outline"
          size="sm"
          aria-label="Erneut versuchen"
          onClick={onRetry}
          className={cn(HEADER_HIT, 'touch:h-10 phone:size-10 phone:px-0')}
        >
          <RotateCw className="hidden size-4 phone:inline" />
          <span className="phone:hidden">Erneut versuchen</span>
        </Button>
      </span>
    )
  }
  if (status.state === 'saving') {
    return (
      <span className="flex items-center gap-1.5 text-sm text-muted-foreground phone:shrink-0 phone:whitespace-nowrap">
        <Loader2 className="size-4 shrink-0 animate-spin" />
        <span>Speichert …</span>
      </span>
    )
  }
  return (
    <span className="flex items-center gap-1.5 text-sm text-muted-foreground phone:shrink-0 phone:whitespace-nowrap">
      <CircleCheck className="size-4 shrink-0" />
      <span>Gespeichert</span>
    </span>
  )
}
