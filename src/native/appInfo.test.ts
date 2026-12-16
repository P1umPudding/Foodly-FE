const m = vi.hoisted(() => ({ getInfo: vi.fn<() => Promise<{ version: string }>>() }))

vi.mock('@capacitor/app', () => ({ App: { getInfo: m.getInfo } }))

import { nativeAppVersion } from './appInfo'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  m.getInfo.mockReset()
})

const nativeShell = () => vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })

describe('nativeAppVersion', () => {
  it('is null on the web and leaves the plugin alone', async () => {
    expect(await nativeAppVersion()).toBeNull()
    expect(m.getInfo).not.toHaveBeenCalled()
  })

  it('reads the versionName in the app', async () => {
    nativeShell()
    m.getInfo.mockResolvedValue({ version: '2026.12.15-abc1234' })
    expect(await nativeAppVersion()).toBe('2026.12.15-abc1234')
  })

  it('is null when the plugin fails', async () => {
    nativeShell()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.getInfo.mockRejectedValue(new Error('not implemented'))
    expect(await nativeAppVersion()).toBeNull()
  })
})
