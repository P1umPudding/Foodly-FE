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

// Release versions are X.Y.Z from package.json (decision 0009, #736). `0.0.0` is the placeholder from before releases
// had versions: the profile then shows only the build.
export const isReleaseVersion = (version: unknown): version is string =>
  typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version)

export const releaseVersion = (version: string): string | null =>
  isReleaseVersion(version) && version !== '0.0.0' ? version : null

// `2026.12.17-de461f2` → `Build 2026.12.17 · de461f2`.
export const buildLabel = (build: string): string => `Build ${build.replace('-', ' · ')}`
