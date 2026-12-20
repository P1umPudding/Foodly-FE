const m = vi.hoisted(() => ({
  prefs: new Map<string, string>(),
  platform: 'android' as 'web' | 'android' | 'ios',
  download: vi.fn(),
  atStart: vi.fn(async (): Promise<{ version: number; result: string } | null> => null),
}))

vi.mock('../api/liveUpdate', () => ({ downloadLiveBundle: m.download, atStartDownload: m.atStart }))

vi.mock('../native/platform', () => ({ isNative: () => m.platform !== 'web', platform: () => m.platform }))
vi.mock('../native/storage', () => ({
  loadPref: async (key: string) => m.prefs.get(key) ?? null,
  savePref: async (key: string, value: string) => void m.prefs.set(key, value),
  withBridgeTimeout: <T>(p: Promise<T>) => p,
}))

import { act, renderHook } from '@testing-library/react'
import { foodly } from '../api'
import {
  announcesUpdate,
  autoCheckAppUpdate,
  checkForAppUpdate,
  canCheckAppUpdate,
  checkedToday,
  LAST_CHECK_KEY,
  resetAppUpdateForTests,
  useAppUpdate,
} from './useAppUpdate'

const AVAILABLE = {
  status: 'available',
  versionName: '2026.12.16-def5678',
  apkUrl: 'https://foodly.example/app/foodly.apk',
  installedVersionName: null,
} as const

const LIVE_DOWNLOAD = {
  status: 'live-download',
  versionName: '0.7.0',
  bundle: { bundleVersion: 414, url: 'https://foodly.example/app/bundle-414.zip', sha256: 'a', minShellVersion: 333 },
  apkUrl: 'https://foodly.example/app/foodly.apk',
} as const
const LIVE_READY = { status: 'live-ready', versionName: '0.7.0', bundleVersion: 414 } as const
const liveFailed = (apkFallback: boolean) =>
  ({ status: 'live-failed', versionName: '0.7.0', apkUrl: LIVE_DOWNLOAD.apkUrl, apkFallback }) as const
const CURRENT = { status: 'current', versionName: '0.6.0' } as const

beforeEach(() => {
  vi.stubEnv('VITE_APP_URL', 'https://foodly.example')
  m.download.mockReset()
  m.atStart.mockReset().mockResolvedValue(null)
  m.prefs.clear()
  m.platform = 'android'
  resetAppUpdateForTests()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const at = (iso: string) => new Date(iso).getTime()
// A new start of the app: the once-per-start guard and the shared state begin afresh; Preferences stay.
const nextStart = (now: number) => {
  resetAppUpdateForTests()
  return autoCheckAppUpdate(now)
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('checkedToday', () => {
  it('is true for the same calendar day, false for the day before and without a check', () => {
    expect(checkedToday(at('2026-12-16T08:00:00'), at('2026-12-16T22:00:00'))).toBe(true)
    expect(checkedToday(at('2026-12-15T08:00:00'), at('2026-12-16T07:55:00'))).toBe(false)
    expect(checkedToday(null, at('2026-12-16T07:55:00'))).toBe(false)
    expect(checkedToday(Number.NaN, at('2026-12-16T07:55:00'))).toBe(false)
  })
})

describe('canCheckAppUpdate', () => {
  it('only in the Android app with an https web address', () => {
    expect(canCheckAppUpdate()).toBe(true)
    m.platform = 'web'
    expect(canCheckAppUpdate()).toBe(false)
    m.platform = 'ios'
    expect(canCheckAppUpdate()).toBe(false)
    m.platform = 'android'
    vi.stubEnv('VITE_APP_URL', 'http://foodly.example')
    expect(canCheckAppUpdate()).toBe(false)
  })
})

describe('autoCheckAppUpdate', () => {
  it('checks once a day and remembers when', async () => {
    const check = vi.spyOn(foodly, 'appUpdate').mockResolvedValue(AVAILABLE)
    expect(await nextStart(at('2026-12-16T08:00:00'))).toEqual(AVAILABLE)
    expect(m.prefs.get(LAST_CHECK_KEY)).toBe(String(at('2026-12-16T08:00:00')))
    expect(await nextStart(at('2026-12-16T20:00:00'))).toBeNull()
    expect(check).toHaveBeenCalledTimes(1)
    expect(await nextStart(at('2026-12-17T07:00:00'))).toEqual(AVAILABLE)
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('tries again on the next start after an offline or failed check', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const check = vi
      .spyOn(foodly, 'appUpdate')
      .mockResolvedValueOnce({ status: 'offline' })
      .mockRejectedValueOnce(new Error('HTTP 403'))
      .mockResolvedValueOnce(CURRENT)
    const now = at('2026-12-16T08:00:00')
    expect(await nextStart(now)).toEqual({ status: 'offline' })
    expect(await nextStart(now)).toBeNull()
    expect(m.prefs.has(LAST_CHECK_KEY)).toBe(false)
    expect(await nextStart(now)).toEqual(CURRENT)
    expect(m.prefs.get(LAST_CHECK_KEY)).toBe(String(now))
    expect(check).toHaveBeenCalledTimes(3)
  })

  it('does nothing on the web', async () => {
    m.platform = 'web'
    const check = vi.spyOn(foodly, 'appUpdate')
    expect(await autoCheckAppUpdate()).toBeNull()
    expect(check).not.toHaveBeenCalled()
  })

  it('runs once per start', async () => {
    const check = vi.spyOn(foodly, 'appUpdate').mockResolvedValue({ status: 'offline' })
    await autoCheckAppUpdate(at('2026-12-16T08:00:00'))
    expect(await autoCheckAppUpdate(at('2026-12-16T08:00:01'))).toBeNull()
    expect(check).toHaveBeenCalledTimes(1)
  })

  it('tells the profile only about a new version', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = renderHook(() => useAppUpdate())
    vi.spyOn(foodly, 'appUpdate').mockRejectedValueOnce(new Error('HTTP 403'))
    await nextStart(at('2026-12-16T08:00:00'))
    await flush()
    expect(result.current).toEqual({ phase: 'idle' })

    vi.spyOn(foodly, 'appUpdate').mockResolvedValueOnce(CURRENT)
    await nextStart(at('2026-12-16T08:00:00'))
    await flush()
    expect(result.current).toEqual({ phase: 'idle' })

    m.prefs.clear()
    vi.spyOn(foodly, 'appUpdate').mockResolvedValueOnce(AVAILABLE)
    await act(() => nextStart(at('2026-12-17T08:00:00')))
    expect(result.current).toEqual({ phase: 'done', result: AVAILABLE })
  })

  it('waits for the start’s download of a new bundle instead of a second one (#794)', async () => {
    let finish: (result: { version: number; result: string }) => void = () => {}
    m.atStart.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue(LIVE_DOWNLOAD)
    const { result } = renderHook(() => useAppUpdate())
    await act(() => nextStart(at('2026-12-19T08:00:00')))
    expect(result.current).toEqual({ phase: 'downloading', versionName: '0.7.0' })
    // A tap meanwhile joins it: no new check, no download of its own.
    void checkForAppUpdate()
    await act(async () => finish({ version: 414, result: 'staged' }))
    expect(result.current).toEqual({ phase: 'done', result: LIVE_READY })
    expect(m.download).not.toHaveBeenCalled()
    expect(foodly.appUpdate).toHaveBeenCalledOnce()
  })

  it('shows how the start’s download ended', async () => {
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue(LIVE_DOWNLOAD)
    const { result } = renderHook(() => useAppUpdate())
    for (const [outcome, apkFallback] of [
      ['failed', false],
      ['given-up', true],
      ['rejected', true],
    ] as const) {
      m.atStart.mockResolvedValue({ version: 414, result: outcome })
      m.prefs.clear()
      await act(() => nextStart(at('2026-12-19T08:00:00')))
      await act(flush)
      expect(result.current).toEqual({ phase: 'done', result: liveFailed(apkFallback) })
    }
    expect(m.download).not.toHaveBeenCalled()
  })

  it('downloads itself when the start downloaded nothing or another version, and leaves a running tap alone', async () => {
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue(LIVE_DOWNLOAD)
    m.download.mockResolvedValue('staged')
    const { result } = renderHook(() => useAppUpdate())
    await act(() => nextStart(at('2026-12-19T08:00:00')))
    await act(flush)
    expect(result.current).toEqual({ phase: 'done', result: LIVE_READY })
    expect(m.download).toHaveBeenCalledOnce()

    // A deploy between the start's check and this one: the start staged 410, not 414.
    m.atStart.mockResolvedValue({ version: 410, result: 'staged' })
    m.prefs.clear()
    await act(() => nextStart(at('2026-12-20T08:00:00')))
    await act(flush)
    expect(m.download).toHaveBeenCalledTimes(2)
    expect(m.download).toHaveBeenLastCalledWith(LIVE_DOWNLOAD.bundle)

    // A tap in progress owns the state.
    m.prefs.clear()
    resetAppUpdateForTests()
    let answer: (update: typeof LIVE_READY) => void = () => {}
    vi.spyOn(foodly, 'appUpdate').mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    void act(() => void checkForAppUpdate())
    vi.spyOn(foodly, 'appUpdate').mockResolvedValueOnce(AVAILABLE)
    await act(() => autoCheckAppUpdate(at('2026-12-21T08:00:00')))
    expect(result.current).toEqual({ phase: 'checking' })
    await act(async () => answer(LIVE_READY))
    expect(result.current).toEqual({ phase: 'done', result: LIVE_READY })
  })

  it('shows a ready or a lost bundle in the profile', async () => {
    const { result } = renderHook(() => useAppUpdate())
    vi.spyOn(foodly, 'appUpdate').mockResolvedValueOnce(liveFailed(true))
    await act(() => nextStart(at('2026-12-19T08:00:00')))
    expect(result.current).toEqual({ phase: 'done', result: liveFailed(true) })
  })
})

describe('checkForAppUpdate with a new web bundle (#794)', () => {
  it('downloads it right away and then offers the restart (AC1, AC2)', async () => {
    let finish: (result: string) => void = () => {}
    m.download.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue(LIVE_DOWNLOAD)
    const { result } = renderHook(() => useAppUpdate())
    await act(async () => void checkForAppUpdate())
    expect(result.current).toEqual({ phase: 'downloading', versionName: '0.7.0' })
    expect(m.download).toHaveBeenCalledExactlyOnceWith(LIVE_DOWNLOAD.bundle)
    await act(async () => finish('staged'))
    expect(result.current).toEqual({ phase: 'done', result: LIVE_READY })
  })

  it('reports a failed download, and the APK once the version is given up (AC3)', async () => {
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue(LIVE_DOWNLOAD)
    m.download.mockResolvedValueOnce('failed').mockResolvedValueOnce('given-up').mockResolvedValueOnce('rejected')
    expect(await checkForAppUpdate()).toEqual(liveFailed(false))
    expect(await checkForAppUpdate()).toEqual(liveFailed(true))
    expect(await checkForAppUpdate()).toEqual(liveFailed(true))
  })
})

describe('announcesUpdate', () => {
  it('toasts a new APK, a new web bundle and one the app no longer gets by itself (AC6)', () => {
    expect(announcesUpdate(AVAILABLE)).toBe(true)
    expect(announcesUpdate(LIVE_DOWNLOAD)).toBe(true)
    expect(announcesUpdate(LIVE_READY)).toBe(true)
    expect(announcesUpdate(liveFailed(true))).toBe(true)
    expect(announcesUpdate(liveFailed(false))).toBe(false)
    expect(announcesUpdate(CURRENT)).toBe(false)
    expect(announcesUpdate({ status: 'offline' })).toBe(false)
    expect(announcesUpdate(null)).toBe(false)
  })
})
