// public/sw.js run in a fake service-worker global: what it precaches, what it answers from the cache and what it
// leaves to the network (#539).
import { describe, expect, it, vi } from 'vitest'
import swSource from '../public/sw.js?raw'
import { injectPrecache } from './swPrecache'

const ORIGIN = 'https://foodly.test'
const BASE = `${ORIGIN}/preview/abc/`

type Handler = (event: unknown) => void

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
      })
    },
  }
}

function startWorker({
  buildId = 'b2',
  iconSet = 's2',
  precache = ['./', 'assets/index-abc.js', 'icons/icon-192.png'],
  caches = fakeCaches(),
  fetch = vi.fn((input: string | { url: string }) =>
    Promise.resolve(new Response(`net:${typeof input === 'string' ? input : input.url}`)),
  ),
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
    const leaf = `${BASE}tag-icons/lucide/leaf.svg`
    const caches = fakeCaches({ 'foodly-icons-vs2': { [leaf]: new Response('cached leaf') } })
    const worker = startWorker({ caches })
    await expect(worker.request('tag-icons/lucide/leaf.svg#i')!.then((r) => r.text())).resolves.toBe('cached leaf')
    expect(worker.fetch).not.toHaveBeenCalled()
  })

  it('fills the icon cache from the network, but never with an error answer (#768)', async () => {
    const fetch = vi.fn((input: string | { url: string }) => {
      const url = typeof input === 'string' ? input : input.url
      return Promise.resolve(
        url.endsWith('missing.svg') ? new Response('nope', { status: 404 }) : new Response(`net:${url}`),
      )
    })
    const caches = fakeCaches()
    const worker = startWorker({ caches, fetch })
    const apple = `${BASE}tag-icons/fluent/1f34e.svg`
    await expect(worker.request('tag-icons/fluent/1f34e.svg')!.then((r) => r.text())).resolves.toBe(`net:${apple}`)
    await expect(worker.request('tag-icons/lucide/missing.svg')!.then((r) => r.status)).resolves.toBe(404)
    expect([...caches.store.get('foodly-icons-vs2')!.keys()]).toEqual([apple])
    expect(caches.store.has('foodly-b2')).toBe(false)
  })

  it('serves precached assets cache-first', async () => {
    const caches = fakeCaches({ 'foodly-b2': { [`${BASE}assets/index-abc.js`]: new Response('cached js') } })
    const worker = startWorker({ caches })
    await expect(worker.request('assets/index-abc.js')!.then((r) => r.text())).resolves.toBe('cached js')
    expect(worker.fetch).not.toHaveBeenCalled()
  })

  it('finds a chunk of the waiting version, but never in foreign caches', async () => {
    const caches = fakeCaches({
      'foodly-b3': { [`${BASE}assets/Next-x.js`]: new Response('next js') },
      'other-app': { [`${BASE}assets/Other-y.js`]: new Response('foreign') },
    })
    const worker = startWorker({ caches })
    await expect(worker.request('assets/Next-x.js')!.then((r) => r.text())).resolves.toBe('next js')
    await expect(worker.request('assets/Other-y.js')!.then((r) => r.text())).resolves.toBe(
      `net:${BASE}assets/Other-y.js`,
    )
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
