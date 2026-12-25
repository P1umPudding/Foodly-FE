import { foodly } from '../api'
import { clearAndroidTimers } from '../native/androidTimers'
import { clearTimersWithoutSession } from './timerSession'

vi.mock('../native/androidTimers')

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.mocked(clearAndroidTimers).mockClear()
})

describe('clearTimersWithoutSession', () => {
  it('clears at a start without a session and at every later sign-out', () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
    const session = vi.spyOn(foodly.auth, 'session').mockReturnValue(null)
    let changed = () => {}
    vi.spyOn(foodly.auth, 'subscribe').mockImplementation((listener) => {
      changed = () => listener(foodly.auth.session())
      return () => {}
    })
    clearTimersWithoutSession()
    expect(clearAndroidTimers).toHaveBeenCalledTimes(1)
    session.mockReturnValue({ userId: 1 })
    changed()
    expect(clearAndroidTimers).toHaveBeenCalledTimes(1)
    session.mockReturnValue(null)
    changed()
    expect(clearAndroidTimers).toHaveBeenCalledTimes(2)
  })

  it('does nothing outside the Android app', () => {
    const subscribe = vi.spyOn(foodly.auth, 'subscribe')
    clearTimersWithoutSession()
    expect(subscribe).not.toHaveBeenCalled()
    expect(clearAndroidTimers).not.toHaveBeenCalled()
  })
})
