// Rollup `output.manualChunks` for `vite build` (#751). Lives in src/ (not vite.config.ts) so tsc and vitest cover it.
//
// The entry chunk outgrew the 800 kB warning limit, mostly with libraries: @postxl/ui-components is one pre-bundled
// file, so every postxl export some chunk uses (e.g. the planer's Calendar) sits in the entry with its dependencies.
// Libraries the entry loads anyway go into their own chunks, so each stays under the limit (the first visit loads as
// much as before, docs/architecture.md). React and the router form one chunk, every other library the second.
//
// Only modules the entry reaches through static imports: a library that only a lazy page imports (jsQR, the app's
// dnd-kit copy, Capacitor in src/native) stays out of the start and keeps loading on demand.
export type ModuleGraph = (id: string) => { isEntry: boolean; importers: readonly string[] } | null

const REACT_PACKAGES = ['react', 'react-dom', 'scheduler', 'react-router']

export function vendorChunk(id: string, getModuleInfo: ModuleGraph): string | undefined {
  const pkg = packageOf(id)
  if (!pkg || !reachedFromEntry(id, getModuleInfo)) return undefined
  return REACT_PACKAGES.includes(pkg) ? 'vendor-react' : 'vendor'
}

function packageOf(id: string): string | undefined {
  const path = id.replace(/\\/g, '/')
  // Ids with a query stay with Rollup: the app's own dnd-kit copy (`?foodly-editor`) must never join the vendor chunk, and the
  // commonjs proxies (`?commonjs-module`) follow the vendor modules that use them.
  if (path.includes('?')) return undefined
  return path.match(/\/node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]
}

// Walks the static importers upwards; a module that only dynamic imports reach has none leading to the entry.
function reachedFromEntry(id: string, getModuleInfo: ModuleGraph, seen = new Set<string>()): boolean {
  if (seen.has(id)) return false
  seen.add(id)
  const info = getModuleInfo(id)
  if (!info) return false
  return info.isEntry || info.importers.some((importer) => reachedFromEntry(importer, getModuleInfo, seen))
}
