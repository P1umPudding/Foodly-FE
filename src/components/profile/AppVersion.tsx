// The build version at the foot of the profile (#561). In the app also the APK's versionName: the native shell and the
// web bundle inside it can differ (a live update, a hand-synced build).
import { nativeAppVersion } from '../../native/appInfo'
import { useRequest } from '../../hooks/useRequest'

export function AppVersion() {
  const app = useRequest(() => nativeAppVersion(), [])
  const text = app.data ? `App ${app.data} · Web ${__FOODLY_VERSION__}` : `Version ${__FOODLY_VERSION__}`
  return <p className="mt-6 text-center text-xs text-muted-foreground tabular-nums">{text}</p>
}
