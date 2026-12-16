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

import { applyStagedBundle, notifyBundleReady, stageBundle, STAGED_KEY, stagedBundleVersion } from './liveUpdate'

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
    m.updater.getNextBundle.mockResolvedValue({ id: 'x', version: '830', status: 'error' })
    await applyStagedBundle()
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
    expect(await stagedBundleVersion()).toBe(830)
  })

  it('discards a bundle with the wrong sha256 and does not try it again', async () => {
    m.updater.download.mockResolvedValue({ id: 'b1', version: '830', checksum: 'c'.repeat(64), status: 'pending' })
    expect(await stageBundle(BUNDLE)).toBe('rejected')
    expect(m.updater.next).not.toHaveBeenCalled()
    expect(m.updater.delete).toHaveBeenCalledWith({ id: 'b1' })
    expect(m.prefs.get(STAGED_KEY)).toBe('830')
  })

  it('leaves a failed download for the next start', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.updater.download.mockRejectedValue(new Error('Checksum failed'))
    expect(await stageBundle(BUNDLE)).toBe('failed')
    expect(m.updater.next).not.toHaveBeenCalled()
    expect(await stagedBundleVersion()).toBeNull()
  })
})
