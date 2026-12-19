// Build-time half of the app-shell service worker (#539): which files public/sw.js precaches and under which build
// id. Pure functions on strings, so they run in the Vite config (Node) and in tests alike; the native build skips it.

// Paths are relative to `base` (the worker resolves them against its own URL). index.html is cached as `./`: hosts
// may redirect /index.html to /, and the shell is what a navigation to the base loads anyway.
export function precacheList(bundleFiles: string[], publicFiles: string[]): string[] {
  // app/ holds the APK release (#560), copied into dist/ after the build: never part of the shell.
  // tag-icons/ (#767) holds ~9 000 icon files and their indexes: loaded on demand, never part of the shell.
  const fromBundle = bundleFiles.filter(
    (file) =>
      !file.endsWith('.map') && file !== 'index.html' && !file.startsWith('app/') && !file.startsWith('tag-icons/'),
  )
  const fromPublic = publicFiles.filter(isShellPublicFile)
  return ['./', ...[...new Set([...fromBundle, ...fromPublic])].sort()]
}

// Icons, manifest and favicon belong to the shell; the mock images in recipes/ and tags/ stay uncached like every
// image, and the worker, redirects and headers are no app files.
function isShellPublicFile(file: string): boolean {
  return file === 'manifest.webmanifest' || file === 'favicon.svg' || file.startsWith('icons/')
}

// `iconSet`: the `set` hash from tag-icons/manifest.json (#767), the version of the worker's tag-icon cache (#768).
export function injectPrecache(workerSource: string, buildId: string, precache: string[], iconSet: string): string {
  const markers = [
    ["/* build-id */ 'dev'", `/* build-id */ ${JSON.stringify(buildId)}`],
    ['/* precache */ []', `/* precache */ ${JSON.stringify(precache)}`],
    ["/* icon-set */ 'dev'", `/* icon-set */ ${JSON.stringify(iconSet)}`],
  ] as const
  return markers.reduce((source, [marker, value]) => {
    if (!source.includes(marker)) throw new Error(`sw.js: marker ${marker} not found`)
    return source.replace(marker, value)
  }, workerSource)
}
