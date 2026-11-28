import { WifiOff } from 'lucide-react'
import { useOffline } from '../../hooks/useOffline'

// The live region stays mounted (empty when online), so screen readers announce the text when it appears. Not
// role="status": pages already use that for their loading states.
export function OfflineBanner() {
  const offline = useOffline()
  return (
    <div aria-live="polite" data-testid="offline-banner">
      {offline && (
        <div className="flex items-center gap-2 border-b bg-muted px-4 py-2 text-sm text-muted-foreground">
          <WifiOff aria-hidden className="size-4 shrink-0" />
          Offline – zeigt gespeicherte Rezepte
        </div>
      )}
    </div>
  )
}
