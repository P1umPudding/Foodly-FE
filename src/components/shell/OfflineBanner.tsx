import { CloudUpload, WifiOff } from 'lucide-react'
import { pendingLabel, useOffline, useOfflineQueue, useQueuedTicks } from '../../hooks/useOffline'

// The live region stays mounted (empty when online), so screen readers announce the text when it appears. Not
// role="status": pages already use that for their loading states. Changes still waiting show online too, e.g. while
// „Hochladen“ allows Wi-Fi only.
export function OfflineBanner() {
  const offline = useOffline()
  const queue = useOfflineQueue()
  const ticks = useQueuedTicks().size
  // Online every tick passes through the queue for a moment (#827); the banner must not flash for it.
  const pending = offline || queue.failed ? queue.pending : queue.pending - ticks
  const parts = [offline && 'Offline – zeigt gespeicherte Inhalte', pending > 0 && pendingLabel(pending)].filter(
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
