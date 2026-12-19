import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const SHA = 'b'.repeat(64)
const m = vi.hoisted(() => ({
  prefs: new Map<string, string>(),
  updater: {
    notifyAppReady: vi.fn(),
    getNextBundle: vi.fn(),
    reload: vi.fn(),
    download: vi.fn(),
    next: vi.fn(),
    delete: vi.fn(),
    setMultiDelay: vi.fn(),
  },
}))

vi.mock('@capgo/capacitor-updater', () => ({ CapacitorUpdater: m.updater }))
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: ({ key }: { key: string }) => Promise.resolve({ value: m.prefs.get(key) ?? null }),
    set: ({ key, value }: { key: string; value: string }) => Promise.resolve(void m.prefs.set(key, value)),
    remove: ({ key }: { key: string }) => Promise.resolve(void m.prefs.delete(key)),
  },
}))

import {
  applyStagedBundle,
  liveUpdateState,
  nextBundleVersion,
  restartWithStagedBundle,
  MAX_DOWNLOAD_ATTEMPTS,
  notifyBundleReady,
  stageBundle,
  STAGED_KEY,
  stagedBundleVersion,
} from './liveUpdate'

const android = () => vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
const release = () => vi.stubEnv('VITE_BUNDLE_VERSION', '820')
const BUNDLE = { version: 830, url: 'https://foodly.example/app/bundle-830.zip', sha256: SHA }

beforeEach(() => {
  m.prefs.clear()
  Object.values(m.updater).forEach((fn) => fn.mockReset().mockResolvedValue(undefined))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('notifyBundleReady', () => {
  it('confirms the bundle in the Android app, never on the web', async () => {
    await notifyBundleReady()
    expect(m.updater.notifyAppReady).not.toHaveBeenCalled()
    android()
    await notifyBundleReady()
    expect(m.updater.notifyAppReady).toHaveBeenCalledOnce()
  })
})

describe('applyStagedBundle', () => {
  it('switches to the queued bundle at start in a release build', async () => {
    android()
    release()
    m.updater.getNextBundle.mockResolvedValue({ id: 'x', version: '830', status: 'pending' })
    await applyStagedBundle()
    expect(m.updater.reload).toHaveBeenCalledOnce()
  })

  it('does nothing without a queued bundle, for a failed one, and outside a release build', async () => {
    android()
    release()
    m.updater.getNextBundle.mockResolvedValue(null)
    await applyStagedBundle()
    for (const status of ['error', 'deleted', 'downloading']) {
      m.updater.getNextBundle.mockResolvedValue({ id: 'x', version: '830', status })
      await applyStagedBundle()
    }
    vi.unstubAllEnvs()
    m.updater.getNextBundle.mockResolvedValue({ id: 'x', version: '830', status: 'pending' })
    await applyStagedBundle()
    expect(m.updater.reload).not.toHaveBeenCalled()
  })
})

describe('stageBundle', () => {
  it('downloads with the sha256 and queues the bundle for the next start', async () => {
    m.updater.download.mockResolvedValue({ id: 'b1', version: '830', checksum: SHA, status: 'pending' })
    expect(await stageBundle(BUNDLE)).toBe('staged')
    expect(m.updater.download).toHaveBeenCalledWith({ url: BUNDLE.url, version: '830', checksum: SHA })
    expect(m.updater.next).toHaveBeenCalledWith({ id: 'b1' })
    expect(m.updater.setMultiDelay).toHaveBeenCalledWith({ delayConditions: [{ kind: 'kill' }] })
    // The delay before next(): otherwise the next switch to the background would reload the app mid-session.
    expect(m.updater.setMultiDelay.mock.invocationCallOrder[0]).toBeLessThan(m.updater.next.mock.invocationCallOrder[0])
    expect(await stagedBundleVersion()).toBe(830)
  })

  it('discards a bundle with the wrong sha256 and does not try it again', async () => {
    m.updater.download.mockResolvedValue({ id: 'b1', version: '830', checksum: 'c'.repeat(64), status: 'pending' })
    expect(await stageBundle(BUNDLE)).toBe('rejected')
    expect(m.updater.next).not.toHaveBeenCalled()
    expect(m.updater.delete).toHaveBeenCalledWith({ id: 'b1' })
    expect(m.prefs.get(STAGED_KEY)).toBe('830')
  })

  it('retries a failed download at the next starts, then gives the version up', async () => {
    // The plugin refuses a wrong sha256 this way, too: „Failed to download from: <url>“.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.updater.download.mockRejectedValue(new Error(`Failed to download from: ${BUNDLE.url}`))
    for (let i = 1; i < MAX_DOWNLOAD_ATTEMPTS; i++) {
      expect(await stageBundle(BUNDLE)).toBe('failed')
      expect(await stagedBundleVersion()).toBeNull()
    }
    expect(await stageBundle(BUNDLE)).toBe('given-up')
    expect(await stagedBundleVersion()).toBe(830)
    expect(m.updater.next).not.toHaveBeenCalled()
  })

  it('counts the attempts per version', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.updater.download.mockRejectedValue(new Error('offline'))
    for (let i = 1; i < MAX_DOWNLOAD_ATTEMPTS; i++) await stageBundle(BUNDLE)
    await stageBundle({ ...BUNDLE, version: 831 })
    expect(await stagedBundleVersion()).toBeNull()
  })
})

describe('nextBundleVersion (#794)', () => {
  it('reads the queued bundle’s version, only for a ready one', async () => {
    m.updater.getNextBundle.mockResolvedValueOnce({ id: 'x', version: '830', status: 'pending' })
    expect(await nextBundleVersion()).toBe(830)
    m.updater.getNextBundle.mockResolvedValueOnce({ id: 'x', version: '830', status: 'success' })
    expect(await nextBundleVersion()).toBe(830)
    m.updater.getNextBundle.mockResolvedValueOnce({ id: 'x', version: '830', status: 'error' })
    expect(await nextBundleVersion()).toBeNull()
    // A deleted bundle's info has no version; the builtin one carries the APK's versionName.
    m.updater.getNextBundle.mockResolvedValueOnce({ id: 'x', version: null, status: 'pending' })
    expect(await nextBundleVersion()).toBeNull()
    m.updater.getNextBundle.mockResolvedValueOnce({ id: 'builtin', version: '0.6.0', status: 'success' })
    expect(await nextBundleVersion()).toBeNull()
    m.updater.getNextBundle.mockResolvedValueOnce(null)
    expect(await nextBundleVersion()).toBeNull()
  })
})

describe('liveUpdateState (#794)', () => {
  it('collects running, staged and queued bundle in a release build on Android', async () => {
    expect(await liveUpdateState()).toBeUndefined()
    android()
    expect(await liveUpdateState()).toBeUndefined()
    release()
    m.prefs.set(STAGED_KEY, '830')
    m.updater.getNextBundle.mockResolvedValue({ id: 'x', version: '830', status: 'pending' })
    expect(await liveUpdateState()).toEqual({ active: 820, staged: 830, next: 830 })
  })

  it('leaves the live cases out when the plugin fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    android()
    release()
    m.updater.getNextBundle.mockRejectedValue(new Error('bridge'))
    expect(await liveUpdateState()).toBeUndefined()
  })
})

describe('restartWithStagedBundle (#794)', () => {
  it('waits for saves in flight, then reloads into the queued bundle', async () => {
    m.updater.getNextBundle.mockResolvedValue({ id: 'x', version: '830', status: 'pending' })
    const order: string[] = []
    m.updater.reload.mockImplementation(async () => void order.push('reload'))
    let landSave = () => {}
    const save = new Promise<void>((resolve) => (landSave = resolve))
    const restart = restartWithStagedBundle(830, () => save.then(() => void order.push('saved')))
    let settled = false
    void restart.then(() => (settled = true))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(m.updater.reload).not.toHaveBeenCalled()
    landSave()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(order).toEqual(['saved', 'reload'])
    // The WebView reloads: the promise never settles.
    expect(settled).toBe(false)
  })

  it('reports nothing queued and a refused reload', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.updater.getNextBundle.mockResolvedValueOnce({ id: 'x', version: '829', status: 'pending' })
    expect(await restartWithStagedBundle(830)).toBe('nothing')
    m.updater.getNextBundle.mockResolvedValueOnce(null)
    expect(await restartWithStagedBundle(830)).toBe('nothing')
    expect(m.updater.reload).not.toHaveBeenCalled()
    m.updater.getNextBundle.mockResolvedValueOnce({ id: 'x', version: '830', status: 'pending' })
    m.updater.reload.mockRejectedValueOnce(new Error('reload failed'))
    expect(await restartWithStagedBundle(830)).toBe('failed')
  })
})
