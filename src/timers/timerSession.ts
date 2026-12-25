// The Android app's timer notifications (#656) belong to the signed-in user. TimerProvider clears them when it unmounts
// at a sign-out; without one (the login page after a start or reload, „Datenschutz“) this does. Called once at the start.
import { foodly } from '../api'
import { clearAndroidTimers } from '../native/androidTimers'
import { platform } from '../native/platform'

export function clearTimersWithoutSession(): void {
  if (platform() !== 'android') return
  const check = () => {
    if (!foodly.auth.session()) clearAndroidTimers()
  }
  check()
  foodly.auth.subscribe(check)
}
