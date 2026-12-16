// „App installieren“ in the profile (#561): the APK in an Android browser, the browser's own install prompt on a desktop
// that offers one, the home-screen hint on iOS. Hidden in the app, in an installed PWA and in browsers without a way
// to install (Firefox desktop).
import { Button, Card } from '@postxl/ui-components'
import { Download } from 'lucide-react'
import { foodly } from '../../api'
import { APK_URL } from '../../api/appRelease'
import { promptInstall, useInstallTarget } from '../../hooks/useInstallTarget'
import { useRequest } from '../../hooks/useRequest'
import type { InstallTarget } from '../../lib/installTarget'
import { formatMb } from './OfflineSettings'

const CARD = 'mb-5 gap-0 px-1 py-0.5'
const SECTION_HEADING = 'mb-2 text-xs font-semibold text-subtle-foreground'

export function InstallApp() {
  const target = useInstallTarget()
  if (!target) return null
  return (
    <section aria-labelledby="profile-install">
      <h2 id="profile-install" className={SECTION_HEADING}>
        App installieren
      </h2>
      <Card className={CARD}>
        <div className="flex flex-col items-start gap-3 p-3">
          <p>Foodly gibt es als App, die auch offline funktioniert.</p>
          <InstallAction target={target} />
        </div>
      </Card>
    </section>
  )
}

function InstallAction({ target }: { target: InstallTarget }) {
  if (target === 'android') return <ApkDownload />
  if (target === 'prompt') {
    return (
      <Button variant="outline" className="touch:h-10" onClick={() => void promptInstall()}>
        <Download aria-hidden className="size-4" />
        Als App installieren
      </Button>
    )
  }
  return <p className="text-sm text-muted-foreground">In Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.</p>
}

// The size is a detail: without version.json (not released yet, offline) the button stays and only the size goes.
function ApkDownload() {
  const release = useRequest(() => foodly.appRelease(), [])
  const size = release.data ? formatMb(release.data.size / 1_000_000) : null
  return (
    <>
      <div className="flex items-center gap-3">
        <Button asChild variant="outline" className="touch:h-10">
          <a href={APK_URL} download="foodly.apk">
            <Download aria-hidden className="size-4" />
            App herunterladen
          </a>
        </Button>
        {size && <span className="text-sm text-muted-foreground tabular-nums">{size}</span>}
      </div>
      <p className="text-sm text-muted-foreground">
        Nach dem Download öffnen. Android fragt einmal, ob der Browser Apps installieren darf: erlauben.
      </p>
    </>
  )
}
