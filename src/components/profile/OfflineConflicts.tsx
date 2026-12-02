// Offline changes the server rejected (O4), in the profile's „Offline“ section. No merge: the user copies the
// change as text and enters it again by hand, or dismisses it. Hidden while there are none.
import { Button, Card, cn, toast } from '@postxl/ui-components'
import { foodly } from '../../api'
import type { Conflict } from '../../api/offline/conflicts'
import { useOfflineConflicts } from '../../hooks/useOffline'
import { ROW_DIVIDER } from '../rowDivider'

const at = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' })

export function OfflineConflicts() {
  const conflicts = useOfflineConflicts()
  if (conflicts.length === 0) return null
  return (
    <div aria-labelledby="offline-conflicts" role="group">
      <h3 id="offline-conflicts" className="mb-2 text-xs font-semibold text-subtle-foreground">
        Nicht übernommene Änderungen
      </h3>
      <Card className="mb-5 gap-0 px-1 py-0.5">
        <ul>
          {conflicts.map((conflict) => (
            <ConflictRow key={conflict.id} conflict={conflict} />
          ))}
        </ul>
      </Card>
    </div>
  )
}

function ConflictRow({ conflict }: { conflict: Conflict }) {
  const copy = async () => {
    try {
      // Missing outside a secure context (plain-http LAN address) and in some webviews.
      if (!navigator.clipboard) throw new Error('no clipboard')
      await navigator.clipboard.writeText(conflict.text)
      toast.success('In die Zwischenablage kopiert')
    } catch {
      toast.error('Kopieren nicht möglich')
    }
  }
  return (
    <li className={cn('flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-md p-3', ROW_DIVIDER)}>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{conflict.name}</span>
        <span className="block text-sm text-destructive">{`${conflict.action}: ${conflict.message}`}</span>
        <time dateTime={new Date(conflict.at).toISOString()} className="block text-sm text-muted-foreground">
          {at.format(conflict.at)}
        </time>
      </span>
      <span className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          className="touch:h-10"
          aria-label={`Meine Änderung kopieren: ${conflict.name}`}
          onClick={() => void copy()}
        >
          Meine Änderung kopieren
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="touch:h-10"
          aria-label={`Verwerfen: ${conflict.name}`}
          onClick={() => void foodly.offline.dismissConflict(conflict.id)}
        >
          Verwerfen
        </Button>
      </span>
    </li>
  )
}
