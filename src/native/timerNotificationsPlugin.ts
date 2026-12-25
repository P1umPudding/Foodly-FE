// The TimerNotifications plugin's JS side (#656), loaded only on demand by androidTimers.ts, so that neither
// @capacitor/core nor registerPlugin ends up in the web entry chunk (docs/native.md, Entry-Check).
import { registerPlugin } from '@capacitor/core'

// endAt counts while running, remainingMs while paused; the other one is 0.
export type ShownTimer = {
  id: string
  label: string
  running: boolean
  endAt: number
  remainingMs: number
  durationMs: number
}

// A button tapped in a notification, with the state the timer has since. `seq` grows with every action.
export type TimerAction = {
  seq: number
  id: string
  kind: 'pause' | 'resume' | 'stop'
  endAt: number
  remainingMs: number
}

// What the plugin has on disk. `owner`: whose timers they are, unset before the first sync and after a sign-out; `seq`:
// the last action's number.
export type TimerBoard = { owner?: string; seq: number; timers: ShownTimer[]; actions: TimerAction[] }

interface TimerNotificationsPlugin {
  sync(options: { owner: string; timers: ShownTimer[]; rang: string[]; ack: number }): Promise<void>
  getBoard(): Promise<TimerBoard>
  detach(): Promise<void>
  clear(): Promise<void>
  addListener(event: 'timerAction' | 'timerOpen', handler: () => void): Promise<{ remove: () => Promise<void> }>
}

export const TimerNotifications = registerPlugin<TimerNotificationsPlugin>('TimerNotifications')
