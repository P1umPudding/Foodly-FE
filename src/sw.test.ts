// public/sw.js run in a fake service-worker global: what it precaches, what it answers from the cache and what it
// leaves to the network (#539).
import { describe, expect, it, vi } from 'vitest'
import swSource from '../public/sw.js?raw'
import { injectPrecache } from './swPrecache'

const ORIGIN = 'https://foodly.test'
const BASE = `${ORIGIN}/preview/abc/`

type Handler = (event: unknown) => void

const TYPES: Record<string, string> = { js: 'text/javascript', css: 'text/css; charset=utf-8', woff2: 'font/woff2' }
/** A response with the content type a host sends for this path. */
const file = (path: string, body: string) =>
  new Response(body, { headers: { 'content-type': TYPES[path.split('.').pop()!] ?? 'image/png' } })
/** The SPA fallback: index.html with 200 for a file that doesn't exist. */
const spaFallback = () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html; charset=utf-8' } })

function fakeCaches(initial: Record<string, Record<string, Response>> = {}) {
  const store = new Map(Object.entries(initial).map(([name, entries]) => [name, new Map(Object.entries(entries))]))
  return {
    store,
    keys: () => Promise.resolve([...store.keys()]),
    delete: (name: string) => Promise.resolve(store.delete(name)),
    open: (name: string) => {
      if (!store.has(name)) store.set(name, new Map())
      const entries = store.get(name)!
      return Promise.resolve({
        match: (url: string) => Promise.resolve(entries.get(url)),
        put: (url: string, response: Response) => Promise.resolve(void entries.set(url, response)),
        delete: (url: string) => Promise.resolve(entries.delete(url)),
      })
    },
  }
}

function startWorker({
  buildId = 'b2',
  iconSet = 's2',
  precache = ['./', 'assets/index-abc.js', 'icons/icon-192.png'],
  caches = fakeCaches(),
  fetch = vi.fn((input: string | { url: string }, _init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.url
    return Promise.resolve(file(url, `net:${url}`))
  }),
} = {}) {
  const handlers = new Map<string, Handler>()
  const self = {
    location: { href: `${BASE}sw.js`, origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(() => Promise.resolve()) },
  }
  const source = injectPrecache(swSource, buildId, precache, iconSet)
  new Function('self', 'caches', 'fetch', source)(self, caches, fetch)

  const lifecycle = async (type: string) => {
    let done: Promise<unknown> = Promise.resolve()
    handlers.get(type)!({ waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
  }
  const request = (path: string, init: { mode?: string; method?: string } = {}) => {
    let answer: Promise<Response> | undefined
    const url = new URL(path, BASE).href
    handlers.get('fetch')!({
      request: { url, method: init.method ?? 'GET', mode: init.mode ?? 'cors' },
      respondWith: (r: Promise<Response>) => (answer = r),
    })
    return answer
  }
  return { self, handlers, caches, fetch, lifecycle, request }
}

describe('public/sw.js', () => {
  it('precaches the shell under the build id, without taking over on install', async () => {
    const worker = startWorker()
    await worker.lifecycle('install')
    expect([...worker.caches.store.get('foodly-b2')!.keys()].sort()).toEqual([
      BASE,
      `${BASE}assets/index-abc.js`,
      `${BASE}icons/icon-192.png`,
    ])
    expect(worker.fetch).toHaveBeenCalledWith(BASE, { cache: 'reload' })
    expect(worker.self.skipWaiting).not.toHaveBeenCalled()
  })

  it('takes over only when the app asks', () => {
    const worker = startWorker()
    worker.handlers.get('message')!({ data: { type: 'other' } })
    expect(worker.self.skipWaiting).not.toHaveBeenCalled()
    worker.handlers.get('message')!({ data: { type: 'SKIP_WAITING' } })
    expect(worker.self.skipWaiting).toHaveBeenCalledOnce()
  })

  it('deletes older Foodly caches on activate and keeps foreign ones', async () => {
    const caches = fakeCaches({ 'foodly-b1': {}, 'foodly-b2': {}, 'other-app': {} })
    const worker = startWorker({ caches })
    await worker.lifecycle('activate')
    expect([...caches.store.keys()].sort()).toEqual(['foodly-b2', 'other-app'])
    expect(worker.self.clients.claim).toHaveBeenCalled()
  })

  it('keeps the icon cache of the current set on activate and deletes older sets (#768)', async () => {
    const caches = fakeCaches({ 'foodly-b2': {}, 'foodly-icons-vs1': {}, 'foodly-icons-vs2': {} })
    const worker = startWorker({ caches })
    await worker.lifecycle('activate')
    expect([...caches.store.keys()].sort()).toEqual(['foodly-b2', 'foodly-icons-vs2'])
  })

  it('serves tag icons from the icon cache (#768)', async () => {
    const leaf = `${BASE}tag-icons/lucide/l.svg`
    const caches = fakeCaches({ 'foodly-icons-vs2': { [leaf]: new Response('cached leaf') } })
    const worker = startWorker({ caches })
    await expect(worker.request('tag-icons/lucide/l.svg#i-leaf')!.then((r) => r.text())).resolves.toBe('cached leaf')
    expect(worker.fetch).not.toHaveBeenCalled()
  })

  it('fills the icon cache from the network, only with real icon files (#768)', async () => {
    const svg = { 'content-type': 'image/svg+xml' }
    const fetch = vi.fn((input: string | { url: string }) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.endsWith('missing.svg')) return Promise.resolve(new Response('nope', { status: 404, headers: svg }))
      // The host's SPA fallback: index.html with 200 for a file that doesn't exist.
      if (url.endsWith('gone.svg'))
        return Promise.resolve(new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }))
      return Promise.resolve(new Response(`net:${url}`, { headers: svg }))
    })
    const caches = fakeCaches()
    const worker = startWorker({ caches, fetch })
    const apple = `${BASE}tag-icons/fluent/1f34e.svg`
    await expect(worker.request('tag-icons/fluent/1f34e.svg')!.then((r) => r.text())).resolves.toBe(`net:${apple}`)
    await expect(worker.request('tag-icons/lucide/missing.svg')!.then((r) => r.status)).resolves.toBe(404)
    await expect(worker.request('tag-icons/lucide/gone.svg')!.then((r) => r.status)).resolves.toBe(200)
    await Promise.resolve()
    expect([...caches.store.get('foodly-icons-vs2')!.keys()]).toEqual([apple])
    expect(caches.store.has('foodly-b2')).toBe(false)
  })

  it('still answers an icon when the cache is full (#768)', async () => {
    const caches = fakeCaches()
    const open = caches.open
    caches.open = (name: string) =>
      open(name).then((cache) => ({
        ...cache,
        put: () => Promise.reject(new DOMException('full', 'QuotaExceededError')),
      }))
    const fetch = vi.fn(() => Promise.resolve(new Response('leaf', { headers: { 'content-type': 'image/svg+xml' } })))
    const worker = startWorker({ caches, fetch })
    await expect(worker.request('tag-icons/lucide/leaf.svg')!.then((r) => r.text())).resolves.toBe('leaf')
  })

  it('serves precached assets cache-first', async () => {
    const caches = fakeCaches({ 'foodly-b2': { [`${BASE}assets/index-abc.js`]: file('a.js', 'cached js') } })
    const worker = startWorker({ caches })
    await expect(worker.request('assets/index-abc.js')!.then((r) => r.text())).resolves.toBe('cached js')
    expect(worker.fetch).not.toHaveBeenCalled()
  })

  it('finds a chunk of the waiting version, but never in foreign caches', async () => {
    const caches = fakeCaches({
      'foodly-b3': { [`${BASE}assets/Next-x.js`]: file('a.js', 'next js') },
      'other-app': { [`${BASE}assets/Other-y.js`]: file('a.js', 'foreign') },
    })
    const worker = startWorker({ caches })
    await expect(worker.request('assets/Next-x.js')!.then((r) => r.text())).resolves.toBe('next js')
    await expect(worker.request('assets/Other-y.js')!.then((r) => r.text())).resolves.toBe(
      `net:${BASE}assets/Other-y.js`,
    )
  })

  describe('HTML in place of an asset (#860)', () => {
    const css = `${BASE}assets/index-abc.css`
    const urlOf = (input: string | { url: string }) => (typeof input === 'string' ? input : input.url)

    it.each(['assets/index-abc.css', 'assets/index-abc.js', 'assets/inter.woff2', 'icons/icon-192.png'])(
      'fails the install and stores nothing for %s',
      async (path) => {
        const fetch = vi.fn((input: string | { url: string }) =>
          Promise.resolve(urlOf(input).includes(path) ? spaFallback() : file(urlOf(input), 'ok')),
        )
        const worker = startWorker({ precache: ['./', path], fetch })
        await expect(worker.lifecycle('install')).rejects.toThrow(`${path}: got text/html`)
        expect(worker.caches.store.get('foodly-b2')!.has(BASE + path)).toBe(false)
      },
    )

    it('accepts HTML for the shell itself', async () => {
      const worker = startWorker({ precache: ['./'], fetch: vi.fn(() => Promise.resolve(spaFallback())) })
      await worker.lifecycle('install')
      expect(worker.caches.store.get('foodly-b2')!.has(BASE)).toBe(true)
    })

    it('replaces a wrong cached copy with the file loaded past the browser cache', async () => {
      const caches = fakeCaches({ 'foodly-b2': { [css]: spaFallback() } })
      const worker = startWorker({ caches })
      await expect(worker.request('assets/index-abc.css')!.then((r) => r.text())).resolves.toBe(`net:${css}`)
      expect(worker.fetch.mock.calls).toEqual([[css, { cache: 'reload' }]])
      await expect(caches.store.get('foodly-b2')!.get(css)!.clone().text()).resolves.toBe(`net:${css}`)
      await worker.request('assets/index-abc.css')
      expect(worker.fetch).toHaveBeenCalledOnce()
    })

    it('loads again past the browser cache when that holds the HTML', async () => {
      const fetch = vi.fn((input: string | { url: string }, init?: RequestInit) =>
        Promise.resolve(init?.cache === 'reload' ? file(urlOf(input), 'fresh') : spaFallback()),
      )
      const worker = startWorker({ fetch })
      await expect(worker.request('assets/index-abc.css')!.then((r) => r.text())).resolves.toBe('fresh')
    })

    it('gets past a CDN that keeps the HTML, on install and on request', async () => {
      const fetch = vi.fn((input: string | { url: string }) =>
        Promise.resolve(urlOf(input).includes('.css?sw=') ? file('a.css', 'real css') : spaFallback()),
      )
      const worker = startWorker({ precache: ['./', 'assets/index-abc.css'], fetch })
      await expect(worker.request('assets/index-abc.css')!.then((r) => r.text())).resolves.toBe('real css')
      await worker.lifecycle('install')
      const stored = worker.caches.store.get('foodly-b2')!
      expect([...stored.keys()].sort()).toEqual([BASE, css])
      await expect(stored.get(css)!.text()).resolves.toBe('real css')
    })

    it('stores nothing when the network has only HTML, too', async () => {
      const wrong = spaFallback()
      const caches = fakeCaches({ 'foodly-b2': { [css]: wrong } })
      const worker = startWorker({ caches, fetch: vi.fn(() => Promise.resolve(spaFallback())) })
      await worker.request('assets/index-abc.css')
      await worker.request('assets/Other-x.js')
      expect([...caches.store.get('foodly-b2')!.entries()]).toEqual([[css, wrong]])
    })

    it('passes a 404 on without asking twice', async () => {
      const worker = startWorker({ fetch: vi.fn(() => Promise.resolve(new Response('gone', { status: 404 }))) })
      await expect(worker.request('assets/Old-x.js')!.then((r) => r.status)).resolves.toBe(404)
      expect(worker.fetch).toHaveBeenCalledOnce()
    })

    it('clears wrong copies from the running version’s cache once installed, so a reload heals', async () => {
      const js = `${BASE}assets/index-abc.js`
      const caches = fakeCaches({
        'foodly-b1': { [css]: spaFallback(), [js]: file(js, 'old js') },
        'other-app': { [css]: spaFallback() },
      })
      const worker = startWorker({ caches, precache: ['./', 'assets/index-abc.css', 'assets/index-abc.js'] })
      await worker.lifecycle('install')
      expect([...caches.store.get('foodly-b1')!.keys()]).toEqual([js])
      expect(caches.store.get('foodly-b2')!.has(css)).toBe(true)
      expect(caches.store.get('other-app')!.has(css)).toBe(true)
      expect(worker.self.skipWaiting).not.toHaveBeenCalled()
    })
  })

  it('never answers /api, images or other unlisted requests', () => {
    const caches = fakeCaches({ 'foodly-b2': { [`${ORIGIN}/api/v1/recipes`]: new Response('stale') } })
    const worker = startWorker({ caches, precache: ['./', `${ORIGIN}/api/v1/recipes`] })
    expect(worker.request('/api/v1/recipes')).toBeUndefined()
    expect(worker.request('api/v1/recipes')).toBeUndefined()
    expect(worker.request('/api/v1/recipes/5', { mode: 'navigate' })).toBeUndefined()
    expect(worker.request('recipes/1.png')).toBeUndefined()
    expect(worker.request('/app/version.json')).toBeUndefined()
    expect(worker.request('/app/foodly.apk', { mode: 'navigate' })).toBeUndefined()
    expect(worker.request('app/foodly.apk', { mode: 'navigate' })).toBeUndefined()
    expect(worker.request('https://api.foodly.test/api/v1/recipes')).toBeUndefined()
    expect(worker.request('assets/index-abc.js', { method: 'POST' })).toBeUndefined()
  })

  it('loads navigations from the network while online', async () => {
    const caches = fakeCaches({ 'foodly-b2': { [BASE]: new Response('cached shell') } })
    const worker = startWorker({ caches })
    await expect(worker.request('recipes/5', { mode: 'navigate' })!.then((r) => r.text())).resolves.toBe(
      `net:${BASE}recipes/5`,
    )
  })

  it('falls back to the cached shell for any deep link without network', async () => {
    const caches = fakeCaches({ 'foodly-b2': { [BASE]: new Response('cached shell') } })
    const worker = startWorker({ caches, fetch: vi.fn(() => Promise.reject(new TypeError('offline'))) })
    await expect(worker.request('recipes/5', { mode: 'navigate' })!.then((r) => r.text())).resolves.toBe('cached shell')
  })

  it('falls back to the cached shell when the network hangs', async () => {
    vi.useFakeTimers()
    try {
      const caches = fakeCaches({ 'foodly-b2': { [BASE]: new Response('cached shell') } })
      const worker = startWorker({ caches, fetch: vi.fn(() => new Promise<Response>(() => {})) })
      const answer = worker.request('', { mode: 'navigate' })!
      await vi.advanceTimersByTimeAsync(3000)
      await expect(answer.then((r) => r.text())).resolves.toBe('cached shell')
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves navigations outside its scope alone', () => {
    const worker = startWorker()
    expect(worker.request('/elsewhere', { mode: 'navigate' })).toBeUndefined()
  })
})
