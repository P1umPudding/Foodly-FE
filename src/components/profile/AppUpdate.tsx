// „Nach Updates suchen“ in the Android app (#562), where the profile shows no „App installieren“. The update opens the
// APK in the browser: Android downloads it and the user taps „Installieren“. No installer of our own (no
// REQUEST_INSTALL_PACKAGES, no FileProvider): the user has to confirm the install either way.
import { Button, Card } from '@postxl/ui-components'
import { Download, RefreshCw } from 'lucide-react'
import { updateLabel } from '../../api/appRelease'
import { canCheckAppUpdate, checkForAppUpdate, useAppUpdate, type AppUpdateState } from '../../hooks/useAppUpdate'
import { openExternal } from '../../native/openExternal'

const CARD = 'mb-5 gap-0 px-1 py-0.5'
const SECTION_HEADING = 'mb-2 text-xs font-semibold text-subtle-foreground'

function statusText(state: AppUpdateState): string | null {
  if (state.phase === 'checking') return 'Suche nach Updates …'
  if (state.phase === 'failed') return 'Prüfung gerade nicht möglich. Später noch einmal versuchen.'
  if (state.phase !== 'done') return null
  if (state.result.status === 'current') return 'Foodly ist aktuell.'
  if (state.result.status === 'offline') return 'Offline. Zum Suchen braucht Foodly eine Verbindung.'
  return null
}

export function AppUpdate() {
  const state = useAppUpdate()
  if (!canCheckAppUpdate()) return null
  const update = state.phase === 'done' && state.result.status === 'available' ? state.result : null
  const status = statusText(state)
  return (
    <section aria-labelledby="profile-app-update">
      <h2 id="profile-app-update" className={SECTION_HEADING}>
        App-Update
      </h2>
      <Card className={CARD}>
        <div className="flex flex-col items-start gap-3 p-3">
          {update ? (
            <>
              <Button variant="outline" className="touch:h-10" onClick={() => openExternal(update.apkUrl)}>
                <Download aria-hidden className="size-4" />
                {updateLabel(update.installedVersionName, update.versionName)}
              </Button>
              <p className="text-sm text-muted-foreground">
                Die Datei wird im Browser geladen. Danach öffnen und installieren.
              </p>
            </>
          ) : (
            <Button
              variant="outline"
              className="touch:h-10"
              disabled={state.phase === 'checking'}
              onClick={() => void checkForAppUpdate()}
            >
              <RefreshCw aria-hidden className="size-4" />
              Nach Updates suchen
            </Button>
          )}
          <p role="status" className="text-sm text-muted-foreground empty:hidden">
            {status}
          </p>
        </div>
      </Card>
    </section>
  )
}
