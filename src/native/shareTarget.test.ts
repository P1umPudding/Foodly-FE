// #645: the ShareTarget plugin mocked; a share from the cold start (waiting in the plugin) and one while the app runs
// (the event) both reach the handler, text and photo alike.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  queue: [] as object[],
  fire: null as (() => void) | null,
  remove: vi.fn(() => Promise.resolve()),
  registerPlugin: vi.fn(),
}))

vi.mock('@capacitor/core', () => ({
  registerPlugin: m.registerPlugin,
  Capacitor: { convertFileSrc: (path: string) => `https://localhost/_capacitor_file_${path.replace('file://', '')}` },
}))

const flush = () => new Promise((resolve) => setTimeout(resolve, 20))

async function load(platform: 'android' | 'ios' | null) {
  vi.resetModules()
  if (platform) vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => platform })
  return import('./shareTarget')
}

beforeEach(() => {
  m.queue.length = 0
  m.fire = null
  m.remove.mockClear()
  m.registerPlugin.mockReset().mockReturnValue({
    consume: () => Promise.resolve(m.queue.shift() ?? {}),
    addListener: (_event: string, fn: () => void) => {
      m.fire = fn
      return Promise.resolve({ remove: m.remove })
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('is a no-op on the web and on iOS, and never loads the plugin', async () => {
  for (const platform of [null, 'ios'] as const) {
    const { onShare } = await load(platform)
    const stop = onShare(vi.fn())
    await flush()
    stop()
  }
  expect(m.registerPlugin).not.toHaveBeenCalled()
})

it('takes a text shared at the cold start, then one shared while the app runs', async () => {
  m.queue.push({ kind: 'text', text: 'Schau mal https://example.org/r', subject: null })
  const { onShare } = await load('android')
  const handler = vi.fn()
  const stop = onShare(handler)
  await flush()
  expect(m.registerPlugin).toHaveBeenCalledWith('ShareTarget')
  expect(handler).toHaveBeenLastCalledWith({ kind: 'text', text: 'Schau mal https://example.org/r' })

  m.queue.push({ kind: 'text', text: null, subject: 'https://example.org/s' })
  m.fire!()
  await flush()
  expect(handler).toHaveBeenLastCalledWith({ kind: 'text', text: 'https://example.org/s' })
  expect(handler).toHaveBeenCalledTimes(2)
  stop()
  expect(m.remove).toHaveBeenCalled()
})

it('reads a shared photo from the app cache, at the cold start and while running', async () => {
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => new Response(new Blob(['jpeg-bytes']), { status: 200 }))
  m.queue.push({ kind: 'image', path: '/data/cache/shared/shared-photo', mimeType: 'image/jpeg' })
  const { onShare } = await load('android')
  const handler = vi.fn()
  onShare(handler)
  await flush()
  await flush()

  expect(fetchSpy).toHaveBeenCalledWith('https://localhost/_capacitor_file_/data/cache/shared/shared-photo')
  const first = handler.mock.calls[0][0] as { kind: string; photo: Blob }
  expect(first.kind).toBe('image')
  expect(first.photo.type).toBe('image/jpeg')

  m.queue.push({ kind: 'image', path: '/data/cache/shared/shared-photo', mimeType: 'image/png' })
  m.fire!()
  await flush()
  await flush()
  expect((handler.mock.calls[1][0] as { photo: Blob }).photo.type).toBe('image/png')
})

it('reports a photo that is too large or unreadable', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }))
  m.queue.push({ kind: 'error', reason: 'too-large' })
  const { onShare } = await load('android')
  const handler = vi.fn()
  onShare(handler)
  await flush()
  expect(handler).toHaveBeenLastCalledWith({ kind: 'error', reason: 'too-large' })

  m.queue.push({ kind: 'image', path: '/gone' })
  m.fire!()
  await flush()
  await flush()
  expect(handler).toHaveBeenLastCalledWith({ kind: 'error', reason: 'unreadable' })
})

it('stays quiet when nothing was shared, and when an older shell lacks the plugin', async () => {
  const { onShare } = await load('android')
  const handler = vi.fn()
  onShare(handler)
  await flush()
  expect(handler).not.toHaveBeenCalled()

  m.registerPlugin.mockReturnValue({
    consume: () => Promise.reject(new Error('"ShareTarget" plugin is not implemented on android')),
    addListener: () => Promise.reject(new Error('not implemented')),
  })
  const again = await load('android')
  again.onShare(handler)
  await flush()
  expect(handler).not.toHaveBeenCalled()
})
