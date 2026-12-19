// „Nach Updates suchen“ in the Android app (#562), where the profile shows no „App installieren“. The update opens the
// APK in the browser: Android downloads it and the user taps „Installieren“. No installer of our own (no
// REQUEST_INSTALL_PACKAGES, no FileProvider): the user has to confirm the install either way. A newer web bundle
// (#794) comes as live update: shown while it loads, then „Jetzt neu starten“ switches to it right away (else at the
// next start); one the app no longer gets by itself offers the APK as way out.
import { useState } from 'react'
import { Button, Card } from '@postxl/ui-components'
import { Download, RefreshCw, RotateCw } from 'lucide-react'
import { updateLabel, type AppUpdate as AppUpdateResult } from '../../api/appRelease'
import { allPendingSaves } from '../../api/pendingSaves'
import { canCheckAppUpdate, checkForAppUpdate, useAppUpdate, type AppUpdateState } from '../../hooks/useAppUpdate'
import { restartWithStagedBundle } from '../../native/liveUpdate'
import { openExternal } from '../../native/openExternal'

const CARD = 'mb-5 gap-0 px-1 py-0.5'
const SECTION_HEADING = 'mb-2 text-xs font-semibold text-subtle-foreground'

const LIVE_FAILED = 'Update konnte nicht geladen werden. Später noch einmal versuchen.'

function resultText(result: AppUpdateResult): string | null {
  switch (result.status) {
    case 'current':
      return result.versionName ? `Foodly ist aktuell (Version ${result.versionName}).` : 'Foodly ist aktuell.'
    case 'offline':
      return 'Offline. Zum Suchen braucht Foodly eine Verbindung.'
    case 'live-ready':
      return `Version ${result.versionName} ist bereit.`
    case 'live-failed':
      return LIVE_FAILED
    default:
      return null
  }
}

function statusText(state: AppUpdateState): string | null {
  if (state.phase === 'checking') return 'Suche nach Updates …'
  if (state.phase === 'downloading') return `Neue Version ${state.versionName} wird geladen …`
  if (state.phase === 'failed') return 'Prüfung gerade nicht möglich. Später noch einmal versuchen.'
  return state.phase === 'done' ? resultText(state.result) : null
}

// Switches to the queued bundle now; saves still in flight land first. Gone meanwhile (deleted, a newer release): a new
// check decides again (download, or the APK).
function RestartButton({ bundleVersion }: { bundleVersion: number }) {
  const [restart, setRestart] = useState<'idle' | 'running' | 'failed'>('idle')
  const onClick = () => {
    setRestart('running')
    void restartWithStagedBundle(bundleVersion, allPendingSaves).then((outcome) => {
      if (outcome === 'nothing') void checkForAppUpdate()
      else setRestart('failed')
    })
  }
  return (
    <>
      <Button variant="outline" className="touch:h-10" disabled={restart === 'running'} onClick={onClick}>
        <RotateCw aria-hidden className="size-4" />
        Jetzt neu starten
      </Button>
      {restart === 'failed' && (
        <p className="text-sm text-muted-foreground">Neustart nicht möglich. Später noch einmal versuchen.</p>
      )}
    </>
  )
}

export function AppUpdate() {
  const state = useAppUpdate()
  if (!canCheckAppUpdate()) return null
  const result = state.phase === 'done' ? state.result : null
  const update = result?.status === 'available' ? result : null
  const apkFallback = result?.status === 'live-failed' && result.apkFallback ? result.apkUrl : null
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
          ) : result?.status === 'live-ready' ? (
            <RestartButton bundleVersion={result.bundleVersion} />
          ) : (
            <Button
              variant="outline"
              className="touch:h-10"
              disabled={state.phase === 'checking' || state.phase === 'downloading'}
              onClick={() => void checkForAppUpdate()}
            >
              <RefreshCw aria-hidden className="size-4" />
              Nach Updates suchen
            </Button>
          )}
          <p role="status" className="text-sm text-muted-foreground empty:hidden">
            {status}
          </p>
          {apkFallback && (
            <Button variant="link" className="h-auto p-0 touch:min-h-10" onClick={() => openExternal(apkFallback)}>
              <Download aria-hidden className="size-4" />
              APK herunterladen
            </Button>
          )}
        </div>
      </Card>
    </section>
  )
}
