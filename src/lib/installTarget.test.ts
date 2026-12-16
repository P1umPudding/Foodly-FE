import { installTarget, type InstallEnv } from './installTarget'

const UA = {
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  // iPadOS 13+ asks for the desktop site and reports a Mac.
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  chrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
}

const env = (over: Partial<InstallEnv>): InstallEnv => ({
  userAgent: UA.chrome,
  maxTouchPoints: 0,
  native: false,
  standalone: false,
  hasPrompt: false,
  ...over,
})

describe('installTarget', () => {
  it('offers the APK in an Android browser, even when Chrome has its own prompt', () => {
    expect(installTarget(env({ userAgent: UA.android, maxTouchPoints: 5 }))).toBe('android')
    expect(installTarget(env({ userAgent: UA.android, maxTouchPoints: 5, hasPrompt: true }))).toBe('android')
  })

  it('shows the home-screen hint on iPhone and iPad', () => {
    expect(installTarget(env({ userAgent: UA.iphone, maxTouchPoints: 5 }))).toBe('ios')
    expect(installTarget(env({ userAgent: UA.ipad, maxTouchPoints: 5 }))).toBe('ios')
  })

  it('treats a Mac without touch as a desktop', () => {
    expect(installTarget(env({ userAgent: UA.ipad, maxTouchPoints: 0 }))).toBeNull()
    expect(installTarget(env({ userAgent: UA.ipad, maxTouchPoints: 0, hasPrompt: true }))).toBe('prompt')
  })

  it('offers the browser prompt on a desktop that has one, and nothing without', () => {
    expect(installTarget(env({ hasPrompt: true }))).toBe('prompt')
    expect(installTarget(env({}))).toBeNull()
    expect(installTarget(env({ userAgent: UA.firefox }))).toBeNull()
  })

  it('shows nothing in an installed PWA', () => {
    for (const userAgent of [UA.android, UA.iphone, UA.chrome]) {
      expect(installTarget(env({ userAgent, maxTouchPoints: 5, standalone: true, hasPrompt: true }))).toBeNull()
    }
  })

  it('shows nothing in the native app', () => {
    for (const userAgent of [UA.android, UA.iphone, UA.chrome]) {
      expect(installTarget(env({ userAgent, maxTouchPoints: 5, native: true, hasPrompt: true }))).toBeNull()
    }
  })
})
