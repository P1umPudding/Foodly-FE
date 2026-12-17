const m = vi.hoisted(() => ({
  prefs: new Map<string, string>(),
  platform: 'android' as 'web' | 'android' | 'ios',
}))

vi.mock('../native/platform', () => ({ isNative: () => m.platform !== 'web', platform: () => m.platform }))
vi.mock('../native/storage', () => ({
  loadPref: async (key: string) => m.prefs.get(key) ?? null,
  savePref: async (key: string, value: string) => void m.prefs.set(key, value),
  withBridgeTimeout: <T>(p: Promise<T>) => p,
}))

import { act, renderHook } from '@testing-library/react'
import { foodly } from '../api'
import {
  autoCheckAppUpdate,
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

beforeEach(() => {
  vi.stubEnv('VITE_APP_URL', 'https://foodly.example')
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
      .mockResolvedValueOnce({ status: 'current' })
    const now = at('2026-12-16T08:00:00')
    expect(await nextStart(now)).toEqual({ status: 'offline' })
    expect(await nextStart(now)).toBeNull()
    expect(m.prefs.has(LAST_CHECK_KEY)).toBe(false)
    expect(await nextStart(now)).toEqual({ status: 'current' })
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

    vi.spyOn(foodly, 'appUpdate').mockResolvedValueOnce({ status: 'current' })
    await nextStart(at('2026-12-16T08:00:00'))
    await flush()
    expect(result.current).toEqual({ phase: 'idle' })

    m.prefs.clear()
    vi.spyOn(foodly, 'appUpdate').mockResolvedValueOnce(AVAILABLE)
    await act(() => nextStart(at('2026-12-17T08:00:00')))
    expect(result.current).toEqual({ phase: 'done', result: AVAILABLE })
  })
})
