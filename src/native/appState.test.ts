import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  listeners: [] as ((state: { isActive: boolean }) => void)[],
  remove: vi.fn(() => Promise.resolve()),
  addListener: vi.fn(),
}))

vi.mock('@capacitor/app', () => ({ App: { addListener: m.addListener } }))

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

async function load(native: boolean) {
  vi.resetModules()
  if (native) vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
  return import('./appState')
}

beforeEach(() => {
  m.listeners.length = 0
  m.remove.mockClear()
  m.addListener.mockReset().mockImplementation((_event: string, fn: (state: { isActive: boolean }) => void) => {
    m.listeners.push(fn)
    return Promise.resolve({ remove: m.remove })
  })
})

afterEach(() => vi.unstubAllGlobals())

it('is a no-op on the web and never loads the plugin', async () => {
  const { onAppResume } = await load(false)
  const handler = vi.fn()
  const stop = onAppResume(handler)
  await flush()
  expect(m.addListener).not.toHaveBeenCalled()
  stop()
})

it('calls the handler natively when the app becomes active, not when it leaves', async () => {
  const { onAppResume } = await load(true)
  const handler = vi.fn()
  const stop = onAppResume(handler)
  await flush()
  expect(m.addListener).toHaveBeenCalledWith('appStateChange', expect.any(Function))

  m.listeners[0]({ isActive: false })
  expect(handler).not.toHaveBeenCalled()
  m.listeners[0]({ isActive: true })
  expect(handler).toHaveBeenCalledTimes(1)

  stop()
  expect(m.remove).toHaveBeenCalledTimes(1)
  m.listeners[0]({ isActive: true })
  expect(handler).toHaveBeenCalledTimes(1)
})

it('tells when the app leaves the foreground (#837)', async () => {
  const { onAppPause } = await load(true)
  const handler = vi.fn()
  onAppPause(handler)
  await flush()
  m.listeners[0]({ isActive: true })
  expect(handler).not.toHaveBeenCalled()
  m.listeners[0]({ isActive: false })
  expect(handler).toHaveBeenCalledTimes(1)
})

it('removes a listener that is registered after the unsubscribe', async () => {
  const { onAppResume } = await load(true)
  const handler = vi.fn()
  const stop = onAppResume(handler)
  stop()
  await flush()
  expect(m.remove).toHaveBeenCalledTimes(1)
  m.listeners[0]?.({ isActive: true })
  expect(handler).not.toHaveBeenCalled()
})
