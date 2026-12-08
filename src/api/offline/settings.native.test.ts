// The native path of the offline settings (#364). Separate from settings.test.ts: the module keeps the loaded settings
// in memory, so every test imports a fresh copy, with the platform switched to native.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const KEY = 'foodly.offline.settings'

const m = vi.hoisted(() => ({
  native: true,
  store: new Map<string, string>(),
  get: vi.fn<(o: { key: string }) => Promise<{ value: string | null }>>(),
  set: vi.fn<(o: { key: string; value: string }) => Promise<void>>(),
  remove: vi.fn<(o: { key: string }) => Promise<void>>(),
}))

vi.mock('../../native/platform', () => ({ isNative: () => m.native }))
vi.mock('@capacitor/preferences', () => ({ Preferences: { get: m.get, set: m.set, remove: m.remove } }))

async function load() {
  vi.resetModules()
  return import('./settings')
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  m.native = true
  m.store.clear()
  m.get.mockReset().mockImplementation(({ key }) => Promise.resolve({ value: m.store.get(key) ?? null }))
  m.set.mockReset().mockImplementation(({ key, value }) => {
    m.store.set(key, value)
    return Promise.resolve()
  })
  m.remove.mockReset().mockImplementation(({ key }) => {
    m.store.delete(key)
    return Promise.resolve()
  })
})

afterEach(() => {
  localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('offline settings in the native app', () => {
  it('moves settings from localStorage to Preferences once', async () => {
    localStorage.setItem(KEY, JSON.stringify({ enabled: true, limitMb: 2500 }))
    const s = await load()
    await s.loadNativeOfflineSettings()
    expect(s.loadOfflineSettings()).toMatchObject({ enabled: true, limitMb: 2500 })
    await flush()
    expect(JSON.parse(m.store.get(KEY)!)).toMatchObject({ enabled: true, limitMb: 2500 })
    expect(localStorage.getItem(KEY)).toBeNull()

    // The next start reads Preferences only.
    const again = await load()
    await again.loadNativeOfflineSettings()
    expect(again.loadOfflineSettings()).toMatchObject({ enabled: true, limitMb: 2500 })
  })

  it('prefers the Preferences value and drops a leftover localStorage copy', async () => {
    m.store.set(KEY, JSON.stringify({ enabled: true, images: 'always' }))
    localStorage.setItem(KEY, JSON.stringify({ enabled: false }))
    const s = await load()
    await s.loadNativeOfflineSettings()
    expect(s.loadOfflineSettings()).toMatchObject({ enabled: true, images: 'always' })
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('saves to Preferences, not localStorage, and reads the saved value at once', async () => {
    const s = await load()
    await s.loadNativeOfflineSettings()
    const notify = vi.fn()
    s.subscribeOfflineSettings(notify)
    s.saveOfflineSettings({ ...s.DEFAULT_OFFLINE_SETTINGS, enabled: true, limitMb: 1 })
    expect(s.loadOfflineSettings()).toMatchObject({ enabled: true, limitMb: 200 })
    expect(notify).toHaveBeenCalled()
    await flush()
    expect(JSON.parse(m.store.get(KEY)!)).toMatchObject({ enabled: true, limitMb: 200 })
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('gives a new snapshot after the load and after each save, the same one in between', async () => {
    m.store.set(KEY, JSON.stringify({ images: 'off' }))
    const s = await load()
    const before = s.offlineSettingsSnapshot()
    expect(before.images).toBe('wifi')
    await s.loadNativeOfflineSettings()
    const loaded = s.offlineSettingsSnapshot()
    expect(loaded.images).toBe('off')
    expect(s.offlineSettingsSnapshot()).toBe(loaded)
    s.saveOfflineSettings({ ...loaded, enabled: true })
    expect(s.offlineSettingsSnapshot()).not.toBe(loaded)
    expect(s.offlineSettingsSnapshot().enabled).toBe(true)
  })

  it('keeps a choice made before the load finished', async () => {
    let answer!: (v: { value: string | null }) => void
    m.get.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const s = await load()
    const loading = s.loadNativeOfflineSettings()
    s.saveOfflineSettings({ ...s.DEFAULT_OFFLINE_SETTINGS, enabled: true })
    await flush()
    answer({ value: JSON.stringify({ enabled: false }) })
    await loading
    expect(s.loadOfflineSettings().enabled).toBe(true)
  })

  it('falls back to localStorage when Preferences hangs, and never rejects', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    m.get.mockImplementationOnce(() => new Promise(() => {}))
    localStorage.setItem(KEY, JSON.stringify({ enabled: true }))
    const s = await load()
    const loading = s.loadNativeOfflineSettings()
    await vi.advanceTimersByTimeAsync(3_000)
    await expect(loading).resolves.toBeUndefined()
    expect(s.loadOfflineSettings().enabled).toBe(true)
  })

  it('leaves the web build on localStorage without touching the plugin', async () => {
    m.native = false
    const s = await load()
    await s.loadNativeOfflineSettings()
    s.saveOfflineSettings({ ...s.DEFAULT_OFFLINE_SETTINGS, enabled: true })
    await flush()
    expect(JSON.parse(localStorage.getItem(KEY)!).enabled).toBe(true)
    expect(m.get).not.toHaveBeenCalled()
    expect(m.set).not.toHaveBeenCalled()
  })
})
