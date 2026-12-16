import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildBase } from './nativeBuild'

type Module = typeof import('./serviceWorker')

// A ServiceWorkerContainer and registration just real enough for the update flow.
class FakeWorker extends EventTarget {
  state = 'installing'
  postMessage = vi.fn()
  install() {
    this.state = 'installed'
    this.dispatchEvent(new Event('statechange'))
  }
}

class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null
  installing: FakeWorker | null = null
  update = vi.fn(() => Promise.resolve())
  startUpdate() {
    this.installing = new FakeWorker()
    this.dispatchEvent(new Event('updatefound'))
    return this.installing
  }
}

class FakeContainer extends EventTarget {
  controller: object | null = null
  registration = new FakeRegistration()
  register = vi.fn((_url: string) => Promise.resolve(this.registration as unknown))
}

let container: FakeContainer
let sw: Module
const reload = vi.fn()

function webProduction() {
  vi.stubEnv('PROD', true)
  vi.stubEnv('MODE', 'production')
  setReadyState('complete')
}

function setReadyState(state: DocumentReadyState) {
  Object.defineProperty(document, 'readyState', { value: state, configurable: true })
}

async function registered() {
  webProduction()
  sw.registerServiceWorker()
  await vi.waitFor(() => expect(container.register).toHaveBeenCalled())
  await Promise.resolve()
}

beforeEach(async () => {
  vi.resetModules()
  sw = await import('./serviceWorker')
  container = new FakeContainer()
  Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true })
  reload.mockReset()
  sw.page.reload = reload
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'serviceWorker')
  Reflect.deleteProperty(document, 'readyState')
})

describe('registerServiceWorker', () => {
  it('stays off outside a production build (dev, tests)', () => {
    vi.stubEnv('PROD', false)
    sw.registerServiceWorker()
    expect(container.register).not.toHaveBeenCalled()
  })

  it('registers sw.js once in the web production build', () => {
    webProduction()
    sw.registerServiceWorker()
    expect(container.register).toHaveBeenCalledExactlyOnceWith('/sw.js')
  })

  it('stays off in the native build', () => {
    webProduction()
    vi.stubEnv('MODE', 'native')
    sw.registerServiceWorker()
    expect(container.register).not.toHaveBeenCalled()
  })

  it('stays off in the Capacitor shell', () => {
    webProduction()
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true })
    sw.registerServiceWorker()
    expect(container.register).not.toHaveBeenCalled()
  })

  it('does nothing where service workers are unsupported', () => {
    webProduction()
    Reflect.deleteProperty(navigator, 'serviceWorker')
    expect(() => sw.registerServiceWorker()).not.toThrow()
  })

  it('prefixes the worker URL with BASE_URL (the sub-path buildBase sets)', () => {
    webProduction()
    vi.stubEnv('BASE_URL', buildBase('production', '/preview/abc'))
    sw.registerServiceWorker()
    expect(container.register).toHaveBeenCalledExactlyOnceWith('/preview/abc/sw.js')
  })

  it('waits for the load event while the page is still loading', () => {
    webProduction()
    setReadyState('loading')
    sw.registerServiceWorker()
    expect(container.register).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('load'))
    window.dispatchEvent(new Event('load'))
    expect(container.register).toHaveBeenCalledOnce()
  })

  it('logs a failed registration instead of throwing', async () => {
    webProduction()
    const error = new Error('blocked')
    container.register.mockRejectedValue(error)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    sw.registerServiceWorker()
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith(error))
  })
})

describe('update flow', () => {
  it('offers nothing on the very first install (no controller yet)', async () => {
    await registered()
    container.registration.startUpdate().install()
    expect(sw.updateAvailable()).toBe(false)
  })

  it('offers a new version once it has installed next to a running one', async () => {
    container.controller = {}
    const listener = vi.fn()
    sw.subscribeUpdate(listener)
    await registered()
    const worker = container.registration.startUpdate()
    expect(sw.updateAvailable()).toBe(false)
    worker.install()
    expect(sw.updateAvailable()).toBe(true)
    expect(listener).toHaveBeenCalledOnce()
  })

  it('offers a version that was already waiting at startup', async () => {
    container.controller = {}
    container.registration.waiting = new FakeWorker()
    await registered()
    expect(sw.updateAvailable()).toBe(true)
  })

  it('"Neu laden" tells the waiting worker to take over, without activating it on its own', async () => {
    container.controller = {}
    const worker = new FakeWorker()
    container.registration.waiting = worker
    await registered()
    expect(worker.postMessage).not.toHaveBeenCalled()
    sw.applyUpdate()
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'SKIP_WAITING' })
  })

  it('reloads once when the new version takes over a running page', async () => {
    container.controller = {}
    await registered()
    container.dispatchEvent(new Event('controllerchange'))
    container.dispatchEvent(new Event('controllerchange'))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reloads on an update that follows the first install in the same session', async () => {
    await registered()
    container.dispatchEvent(new Event('controllerchange'))
    container.controller = {}
    container.registration.startUpdate().install()
    expect(sw.updateAvailable()).toBe(true)
    container.dispatchEvent(new Event('controllerchange'))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('does not reload when the first install claims the page', async () => {
    await registered()
    container.dispatchEvent(new Event('controllerchange'))
    expect(reload).not.toHaveBeenCalled()
  })

  it('looks for a new version when the app comes back to the foreground', async () => {
    await registered()
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(container.registration.update).toHaveBeenCalledOnce()
    Reflect.deleteProperty(document, 'visibilityState')
  })
})
