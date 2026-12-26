/// <reference types="vitest/config" />
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { buildVersion } from './src/buildVersion'
import { buildBase, nativeEnvError, nativeEnvWarnings } from './src/nativeBuild'
import { headersFile } from './src/securityHeaders'
import { injectPrecache, precacheList } from './src/swPrecache'
import { hasModuleSideEffects } from './src/treeshake'
import { vendorChunk } from './src/vendorChunks'
import { tagIconsPlugin } from './scripts/build-tag-icons.mjs'

// Tests run in one fixed time zone with a daylight-saving change (the planer's local calendar days, #663). Set here,
// before the workers start: a worker thread can't change the zone of the process it shares.
if (process.env.VITEST) process.env.TZ = 'Europe/Berlin'

// Cloudflare Pages reads dist/_headers (#498). Written from the finished index.html, so the CSP hash always matches
// the inline theme script as shipped. Web builds only: the native shell serves dist/ itself and ignores the file.
function securityHeadersPlugin(apiUrl: string | undefined): Plugin {
  return {
    name: 'foodly:security-headers',
    apply: 'build',
    writeBundle(options, bundle) {
      const html = bundle['index.html']
      if (html?.type !== 'asset' || !options.dir) throw new Error('security headers: no index.html in the build')
      writeFileSync(
        join(options.dir, '_headers'),
        headersFile(String(html.source), apiUrl, (s) => createHash('sha256').update(s).digest('base64')),
      )
    },
  }
}

// Fills BUILD_ID, PRECACHE and ICON_SET into dist/sw.js (#539, public/sw.js). The build id hashes every precached file, so any
// change to the shell installs a new worker and a new cache. Web builds only, like the headers.
function swPrecachePlugin(): Plugin {
  let publicDir = ''
  return {
    name: 'foodly:sw-precache',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir
    },
    writeBundle(options, bundle) {
      if (!options.dir || !publicDir) throw new Error('sw precache: no output or public dir')
      const publicFiles = (readdirSync(publicDir, { recursive: true }) as string[])
        .map((file) => file.split(sep).join('/'))
        .filter((file) => statSync(join(publicDir, file)).isFile())
      const precache = precacheList(Object.keys(bundle), publicFiles)
      const hash = createHash('sha256')
      for (const file of precache) {
        if (file === './') continue
        const item = bundle[file]
        const content = item ? (item.type === 'chunk' ? item.code : item.source) : readFileSync(join(publicDir, file))
        hash.update(file).update(content)
      }
      const html = bundle['index.html']
      if (html?.type !== 'asset') throw new Error('sw precache: no index.html in the build')
      hash.update(html.source)
      // tagIconsPlugin wrote the manifest in buildStart; its set hash versions the worker's icon cache (#768).
      const iconSet = JSON.parse(readFileSync(join(publicDir, 'tag-icons', 'manifest.json'), 'utf8')).set
      if (typeof iconSet !== 'string' || !iconSet)
        throw new Error('sw precache: no set hash in tag-icons/manifest.json')
      hash.update(iconSet) // a new icon set is a new worker version, with its own shell cache and toast
      const worker = join(options.dir, 'sw.js')
      const buildId = hash.digest('hex').slice(0, 12)
      writeFileSync(worker, injectPrecache(readFileSync(worker, 'utf8'), buildId, precache, iconSet))
    },
  }
}

// dnd-kit only in lazy chunks, those of the editor and of the planner's CopyAssignment (#523, #853). The pre-bundled
// @postxl/ui-components imports it too (unused, tree-shaken away), and that static import from the entry would make
// Rollup put every dnd-kit module Foodly uses into the entry. So the app's own dnd-kit imports, and the imports inside
// them, resolve to a separate copy (same files, own module ids) that only those reach. postxl's import stays as it is.
// Build only: in dev the chunks don't matter.
// Hence, in the build, a postxl component built on dnd-kit would not see the app's DndContext (and vice versa).
const EDITOR_COPY = '?foodly-editor'
function editorOnlyDndKitPlugin(): Plugin {
  return {
    name: 'foodly-editor-only-dnd-kit',
    enforce: 'pre',
    apply: 'build',
    async resolveId(source, importer, options) {
      if (!source.startsWith('@dnd-kit/') || !importer) return null
      const fromCopy = importer.endsWith(EDITOR_COPY)
      if (!fromCopy && importer.split(sep).join('/').includes('/node_modules/')) return null
      const resolved = await this.resolve(source, fromCopy ? importer.slice(0, -EDITOR_COPY.length) : importer, {
        ...options,
        skipSelf: true,
      })
      return resolved && { ...resolved, id: resolved.id + EDITOR_COPY }
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Skaile preview: served under the proxy sub-path SKAILE_PREVIEW_BASE, with no
  // backend reachable, so mock data is the default unless VITE_API_URL or
  // VITE_MOCK is set (env or .env files). Injected via `define`, not process.env:
  // Vite restarts in-process on .env/config changes and would keep a stale value.
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const inPreview = !!process.env.SKAILE_PREVIEW_BASE?.trim() // `/` counts too
  const forceMock = inPreview && !env.VITE_API_URL && !env.VITE_MOCK
  const previewServer = inPreview ? { host: true, allowedHosts: true as const } : {}

  // `--mode native` (npm run build:native) builds for the Capacitor shell, which serves dist/ from its own root.
  // The guard passes only with VITE_MOCK=1 or a VITE_API_URL (plus VITE_APP_URL), so forceMock is already off there.
  if (mode === 'native') {
    const error = nativeEnvError(env)
    if (error) throw new Error(error)
    nativeEnvWarnings(env).forEach((warning) => console.warn(warning))
  }

  return {
    base: buildBase(mode, process.env.SKAILE_PREVIEW_BASE),
    define: {
      ...(forceMock ? { 'import.meta.env.VITE_MOCK': JSON.stringify('1') } : {}),
      // The release version (decision 0009, #736), shown in the profile above the build.
      __FOODLY_RELEASE__: JSON.stringify(
        (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string })
          .version ?? '',
      ),
      // Shown in the profile (#561). TZ=UTC0: the date in UTC, like the APK's versionName (scripts/build-apk.sh).
      __FOODLY_VERSION__: JSON.stringify(
        buildVersion((args) =>
          execFileSync('git', args, {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
            env: { ...process.env, TZ: 'UTC0' },
          }),
        ),
      ),
    },
    plugins: [
      react(),
      tailwindcss(),
      editorOnlyDndKitPlugin(),
      // public/tag-icons/ for dev, build and native (#767); skipped under Vitest and when its inputs are unchanged.
      tagIconsPlugin(),
      ...(mode === 'native' ? [] : [securityHeadersPlugin(env.VITE_API_URL), swPrecachePlugin()]),
    ],
    // Dev-only: proxy REST calls to the backend so the browser talks same-origin.
    // Avoids CORS entirely — the backend's `Allow-Headers: *` does NOT cover the
    // required `Authorization` header cross-origin. Prod must serve same-origin.
    server: {
      ...previewServer,
      proxy: { '/api': { target: 'http://localhost:8080', changeOrigin: true } },
    },
    preview: previewServer,
    // The limit is generous on purpose (#368) and stays; the libraries the entry loads go into their own chunks (#751).
    build: {
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        treeshake: { moduleSideEffects: hasModuleSideEffects },
        output: { manualChunks: (id, { getModuleInfo }) => vendorChunk(id, getModuleInfo) },
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      // vm contexts keep each file isolated but skip the per-file worker/import cost (#298, ~4x faster).
      // `isolate: false` is no alternative: `vi.mock` leaks into modules other files already loaded.
      pool: 'vmThreads',
      // Fixed cap per worker: the default (memory / maxWorkers) gives a lone worker the whole container,
      // so it only recycles near OOM.
      vmMemoryLimit: '1024MB',
      // Vitest blanks CSS imports, `?raw` included; focusRing.test.ts needs the real token values,
      // phoneVariant.test.ts the real `phone` variant.
      css: { include: [/src\/styles\/(theme|styles)\.css\?raw$/] },
    },
  }
})
