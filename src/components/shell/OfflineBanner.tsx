import { WifiOff } from 'lucide-react'
import { useOffline } from '../../hooks/useOffline'

export function OfflineBanner() {
  const offline = useOffline()
  if (!offline) return null
  return (
    <div role="status" className="flex items-center gap-2 border-b bg-muted px-4 py-2 text-sm text-muted-foreground">
      <WifiOff aria-hidden className="size-4 shrink-0" />
      Offline – zeigt gespeicherte Rezepte
    </div>
  )
}
