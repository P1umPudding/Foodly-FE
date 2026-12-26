import { isAndroid, isNative, platform } from './platform'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('platform', () => {
  it('reports the web without the native shell', () => {
    expect(isNative()).toBe(false)
    expect(platform()).toBe('web')
  })

  it('reads the injected Capacitor global', () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
    expect(isNative()).toBe(true)
    expect(platform()).toBe('android')
  })

  it('Android is the app there or a browser there (#962)', () => {
    expect(isAndroid()).toBe(false)
    const phone = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36'
    vi.stubGlobal('navigator', { userAgent: phone })
    expect(isAndroid()).toBe(true)
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'ios' })
    expect(isAndroid()).toBe(false)
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
    expect(isAndroid()).toBe(true)
  })

  it('falls back to the web for a partial or unknown shell', () => {
    vi.stubGlobal('Capacitor', { getPlatform: () => 'electron' })
    expect(isNative()).toBe(false)
    expect(platform()).toBe('web')
  })
})
