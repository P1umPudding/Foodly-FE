// „App installieren“ in the profile (#561): the APK in an Android browser, the browser's own install prompt on a desktop
// that offers one, the home-screen hint on iOS. Hidden in the app, in an installed PWA and in browsers without a way
// to install (Firefox desktop).
import type { ReactNode } from 'react'
import { Button, Card } from '@postxl/ui-components'
import { Download } from 'lucide-react'
import { foodly } from '../../api'
import { APK_URL, AppNotReleasedError } from '../../api/appRelease'
import { promptInstall, useInstallTarget } from '../../hooks/useInstallTarget'
import { useRequest } from '../../hooks/useRequest'
import { formatMb } from './OfflineSettings'

const CARD = 'mb-5 gap-0 px-1 py-0.5'
const SECTION_HEADING = 'mb-2 text-xs font-semibold text-subtle-foreground'

export function InstallApp() {
  const target = useInstallTarget()
  if (target === 'android') return <ApkDownload />
  if (target === 'prompt') {
    return (
      <InstallSection>
        <Button variant="outline" className="touch:h-10" onClick={() => void promptInstall()}>
          <Download aria-hidden className="size-4" />
          Als App installieren
        </Button>
      </InstallSection>
    )
  }
  if (target === 'ios') {
    return (
      <InstallSection>
        <p className="text-sm text-muted-foreground">Auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.</p>
      </InstallSection>
    )
  }
  return null
}

function InstallSection({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="profile-install">
      <h2 id="profile-install" className={SECTION_HEADING}>
        App installieren
      </h2>
      <Card className={CARD}>
        <div className="flex flex-col items-start gap-3 p-3">
          <p>Foodly gibt es als App, die auch offline funktioniert.</p>
          {children}
        </div>
      </Card>
    </section>
  )
}

// The size is a detail: when version.json fails (offline, server error) the button stays and only the size goes. Only
// a server without an APK hides the section, since the link would download the SPA page.
function ApkDownload() {
  const release = useRequest(() => foodly.appRelease(), [])
  if (release.error instanceof AppNotReleasedError) return null
  const size = release.data ? formatMb(release.data.size / 1_000_000) : null
  return (
    <InstallSection>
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
    </InstallSection>
  )
}
