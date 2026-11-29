import { CloudUpload, WifiOff } from 'lucide-react'
import { pendingLabel, useOffline, useOfflineQueue } from '../../hooks/useOffline'

// The live region stays mounted (empty when online), so screen readers announce the text when it appears. Not
// role="status": pages already use that for their loading states. Changes still waiting show online too, e.g. while
// „Hochladen“ allows Wi-Fi only.
export function OfflineBanner() {
  const offline = useOffline()
  const { pending } = useOfflineQueue()
  const parts = [offline && 'Offline – zeigt gespeicherte Rezepte', pending > 0 && pendingLabel(pending)].filter(
    Boolean,
  )
  return (
    <div aria-live="polite" data-testid="offline-banner">
      {parts.length > 0 && (
        <div className="flex items-center gap-2 border-b bg-muted px-4 py-2 text-sm text-muted-foreground">
          {offline ? (
            <WifiOff aria-hidden className="size-4 shrink-0" />
          ) : (
            <CloudUpload aria-hidden className="size-4 shrink-0" />
          )}
          {parts.join(' · ')}
        </div>
      )}
    </div>
  )
}
