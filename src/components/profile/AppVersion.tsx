// The version at the foot of the profile (#561, #736): the release version of the running web bundle (after a live
// update that bundle's), the build below it, in the app the APK's versionName when it differs (the native shell and the
// bundle inside it can differ), and the server's version once the backend reports one.
import { foodly } from '../../api'
import { buildLabel, releaseVersion } from '../../buildVersion'
import { useRequest } from '../../hooks/useRequest'
import { nativeAppVersion } from '../../native/appInfo'

export interface VersionInfo {
  release: string
  build: string
  shell: string | null
  server: string | null
}

export interface VersionLines {
  main: string
  details: string[]
}

export function versionLines({ release, build, shell, server }: VersionInfo): VersionLines {
  const version = releaseVersion(release)
  const serverLine = server ? [`Server ${server}`] : []
  // Before releases had versions: only the build, as before #736.
  if (!version) return { main: shell ? `App ${shell} · Web ${build}` : `Version ${build}`, details: serverLine }
  const shellLine = shell && shell !== version ? [`App-Hülle ${shell}`] : []
  return { main: `Version ${version}`, details: [buildLabel(build), ...shellLine, ...serverLine] }
}

export function AppVersion() {
  const shell = useRequest(() => nativeAppVersion(), [])
  // Read once per visit; a server from before Backend #735, an error or offline just leaves the line out.
  const server = useRequest(() => foodly.serverVersion(), [])
  const { main, details } = versionLines({
    release: __FOODLY_RELEASE__,
    build: __FOODLY_VERSION__,
    shell: shell.data ?? null,
    server: server.data ?? null,
  })
  return (
    <div className="mt-6 flex flex-col items-center gap-0.5 text-center text-muted-foreground tabular-nums">
      <p className="text-sm">{main}</p>
      {details.map((line) => (
        <p key={line} className="text-xs">
          {line}
        </p>
      ))}
    </div>
  )
}
