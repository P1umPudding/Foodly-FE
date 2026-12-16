// The build's version label, `JJJJ.MM.TT-<kurz-sha>` (#561): commit date in UTC plus the first 7 characters of the
// commit, the same form scripts/build-apk.sh gives the APK's versionName, so web and app read alike. `dev` without
// git (a source tarball, a container without .git). Lives in src/ (not vite.config.ts) so tsc and vitest cover it.

export type RunGit = (args: string[]) => string

export function buildVersion(git: RunGit): string {
  try {
    const [date, commit] = git(['log', '-1', '--date=format-local:%Y.%m.%d', '--format=%cd %H']).trim().split(' ')
    return /^\d{4}\.\d{2}\.\d{2}$/.test(date) && /^[0-9a-f]{40}$/.test(commit ?? '')
      ? `${date}-${commit.slice(0, 7)}`
      : 'dev'
  } catch {
    return 'dev'
  }
}
