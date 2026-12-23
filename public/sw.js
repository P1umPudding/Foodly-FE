// App-shell service worker (#539, docs/decisions/0008-pwa-app-shell-cache.md): Foodly starts without network. The web
// build fills in BUILD_ID and PRECACHE (the `foodly:sw-precache` plugin in vite.config.ts); this file as it stands is
// the template, served unchanged by `vite dev` and copied into the native build, where it is never registered.
//
// - Install precaches the app shell (index.html as `./`, every JS/CSS chunk incl. lazy ones, fonts, icons, manifest)
//   into `foodly-<BUILD_ID>`. No skipWaiting on install: a new version waits until the app asks for it
//   (`SKIP_WAITING`, the "Neu laden" toast in src/serviceWorker.ts) or every Foodly tab is closed.
// - Activate deletes every other `foodly-*` cache, except the tag-icon cache of the current set.
// - Tag icons (`tag-icons/`, #768): cache first into `foodly-icons-v<ICON_SET>`, filled on demand, never precached.
//   ICON_SET is the set hash from tag-icons/manifest.json, so a new icon set gets a new cache and the old one goes.
// - Navigations: network first with a short timeout, then the cached shell (SPA fallback).
// - Precached assets and `assets/*`: cache first (own cache, then a waiting version's). Everything else, `/api`,
//   images and the APK under `app/` included, is never answered from here.
// - HTML in place of a CSS, JS or font file (#860) is never stored: install fails on it and the next try loads again.
//   Such copies from before are skipped, replaced, and cleared from the older caches once this version is installed.
//
// To remove the worker later, ship a self-unregistering sw.js instead of deleting this file (docs/native.md).

const BUILD_ID = /* build-id */ 'dev'
const PRECACHE = /* precache */ []
const ICON_SET = /* icon-set */ 'dev'

const CACHE_PREFIX = 'foodly-'
const CACHE = CACHE_PREFIX + BUILD_ID
const ICON_CACHE_PREFIX = CACHE_PREFIX + 'icons-v'
const ICON_CACHE = ICON_CACHE_PREFIX + ICON_SET
const NAVIGATION_TIMEOUT_MS = 3000
const SHELL_URL = new URL('./', self.location.href).href
const PRECACHED = new Set(PRECACHE.map((path) => new URL(path, self.location.href).href))

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(dropMismatchedCopies))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE && k !== ICON_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || isApi(url) || isAppDownload(url)) return
  if (request.mode === 'navigate') {
    if (url.href.startsWith(SHELL_URL)) event.respondWith(navigation(request))
    return
  }
  url.hash = ''
  if (url.href.startsWith(SHELL_URL + 'tag-icons/')) {
    event.respondWith(iconCacheFirst(request, url.href))
    return
  }
  if (PRECACHED.has(url.href) || url.href.startsWith(SHELL_URL + 'assets/')) {
    event.respondWith(cacheFirst(request, url.href))
  }
})

// The REST base is `/api/v1` by default, at the origin root even under a preview sub-path; a cross-origin
// VITE_API_URL never gets here. Checked for navigations too, so an API URL opened in a tab is never the shell.
function isApi(url) {
  return url.pathname === '/api' || url.pathname.startsWith('/api/') || url.href.startsWith(SHELL_URL + 'api/')
}

// The Android APK and its version.json (#560, scripts/build-apk.sh) are added to dist/app/ after the build. A tap on
// the download link is a navigation; it must reach the file, never the cached shell.
function isAppDownload(url) {
  return url.pathname.startsWith('/app/') || url.href.startsWith(SHELL_URL + 'app/')
}

const EXPECTED_TYPES = [
  [/\.css$/, /^text\/css$/],
  [/\.m?js$/, /^(text|application)\/(x-)?javascript$/],
  [/\.(woff2?|ttf|otf)$/, /^(font\/.+|application\/(x-)?font-.+)$/],
]

function mediaType(response) {
  return (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
}

// A host's SPA fallback answers a missing file with index.html and status 200, so the status alone proves nothing.
function hasExpectedType(href, response) {
  const type = mediaType(response)
  const { pathname } = new URL(href)
  const rule = EXPECTED_TYPES.find(([path]) => path.test(pathname))
  return rule ? rule[1].test(type) : href === SHELL_URL || type !== 'text/html'
}

// Every shell cache, this version's first.
async function shellCaches() {
  const others = (await caches.keys()).filter(
    (key) => key.startsWith(CACHE_PREFIX) && key !== CACHE && !key.startsWith(ICON_CACHE_PREFIX),
  )
  return Promise.all([CACHE, ...others].map((key) => caches.open(key)))
}

// The version still running may be one from before the type check and answer with a wrong copy until it is replaced.
// Without that copy it finds the file in this version's cache, so a plain reload already heals the page.
// Best effort: a failure here must not fail the install.
async function dropMismatchedCopies() {
  try {
    for (const cache of await shellCaches()) {
      for (const href of PRECACHED) {
        const hit = await cache.match(href)
        if (hit && !hasExpectedType(href, hit)) await cache.delete(href)
      }
    }
  } catch (error) {
    console.error(error)
  }
}

// Past the browser's cache, and on a mismatch past the CDN's too: Cloudflare keeps a wrong `immutable` copy at the edge
// and ignores the request's no-cache, but a query makes it another entry. A new one per try, so none can get stuck.
async function fetchFresh(href) {
  const response = await fetch(href, { cache: 'reload' })
  if (!response.ok || hasExpectedType(href, response)) return response
  const retry = await fetch(`${href}?sw=${Date.now()}`, { cache: 'reload' })
  // Rebuilt without the URL it came from, which would become the base URL of a module or stylesheet.
  return new Response(await retry.blob(), { status: retry.status, headers: retry.headers })
}

async function precache() {
  const cache = await caches.open(CACHE)
  await Promise.all(
    [...PRECACHED].map(async (href) => {
      const response = await fetchFresh(href)
      if (!response.ok) throw new Error(`precache ${href}: ${response.status}`)
      if (!hasExpectedType(href, response)) throw new Error(`precache ${href}: got ${mediaType(response)}`)
      // A redirected response can't answer a navigation; store a clean copy (hosts may redirect /index.html to /).
      const clean = response.redirected
        ? new Response(await response.blob(), { status: response.status, headers: response.headers })
        : response
      await cache.put(href, clean)
    }),
  )
}

function cached(href) {
  return caches.open(CACHE).then((cache) => cache.match(href))
}

// Tag icons and their indexes: from the icon cache, else from the network into it. Only real icon files: the host
// answers a missing file with index.html (status 200, SPA fallback), which must never land under an icon's URL. A
// failed put (quota) costs the cache entry, never the answer. Index names carry a content hash; manifest.json and the
// icons come from the set this worker was built with until the next version takes over.
async function iconCacheFirst(request, href) {
  const cache = await caches.open(ICON_CACHE)
  const hit = await cache.match(href)
  if (hit) return hit
  const response = await fetch(request)
  if (response.status === 200 && isIconFile(response)) cache.put(href, response.clone()).catch(() => {})
  return response
}

function isIconFile(response) {
  const type = mediaType(response)
  return type === 'image/svg+xml' || type === 'application/json'
}

// An online reload may already have loaded the next version's index.html while this worker still runs; its chunks
// sit in the waiting worker's cache, so look there too before going to the network. Only Foodly caches, never others.
// The browser's own cache may hold a wrong copy as `immutable`, so a mismatch is loaded again past it (`reload` also
// overwrites that copy).
async function cacheFirst(request, href) {
  const mismatched = []
  for (const cache of await shellCaches()) {
    const hit = await cache.match(href)
    if (hit && hasExpectedType(href, hit)) return hit
    if (hit) mismatched.push(cache)
  }
  if (mismatched.length === 0) {
    const response = await fetch(request)
    if (!response.ok || hasExpectedType(href, response)) return response
  }
  const fresh = await fetchFresh(href)
  if (fresh.ok && hasExpectedType(href, fresh)) {
    // A failed put (quota) costs the cache entry, never the answer.
    await Promise.all(mismatched.map((cache) => cache.put(href, fresh.clone()).catch(() => {})))
  }
  return fresh
}

// Network first so an online start always gets the deployed index.html; after the timeout, or without network, the
// cached shell. Without a cached shell (first visit still precaching) the network answer is awaited after all.
async function navigation(request) {
  const network = fetch(request)
  const timeout = new Promise((resolve) => setTimeout(resolve, NAVIGATION_TIMEOUT_MS))
  try {
    const response = await Promise.race([network, timeout])
    if (response) return response
  } catch {
    // offline: fall through to the cached shell
  }
  return (await cached(SHELL_URL)) || network
}
