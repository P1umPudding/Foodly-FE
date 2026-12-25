// Timer notifications for the native app. JS doesn't run reliably in the background (iOS suspends it), so on iOS every
// running timer gets a local notification at its end time on the way out, and on the way back in they are all
// cancelled again: in the foreground the in-app alarm rings, never both. On Android our own plugin does that and shows
// running timers as well (androidTimers.ts, #656); local-notifications only handles the permissions there.
// Web: no-ops, no plugin is ever loaded.

import type { PluginListenerHandle } from '@capacitor/core'
import { onAndroidTimerOpen, startAndroidTimers, syncAndroidTimers, takeTimerActions } from './androidTimers'
import type { AndroidTimer, ShownTimer, TimerAction } from './androidTimers'
import { isNative, platform } from './platform'

export type NotifiableTimer = AndroidTimer

let plugins: Promise<[typeof import('@capacitor/local-notifications'), typeof import('@capacitor/app')]> | null = null
const loadPlugins = () =>
  (plugins ??= Promise.all([import('@capacitor/local-notifications'), import('@capacitor/app')]))

// One chain for every scheduling call: a quick background → foreground switch must cancel only after the schedule
// has landed, or the notification would ring on top of the in-app alarm.
let queue: Promise<unknown> = Promise.resolve()
function enqueue(op: () => Promise<unknown>): void {
  queue = queue.then(op).catch(() => {})
}

let active = true

export function isActive(): boolean {
  return active
}

// Notification ids are int32 on both platforms; FNV-1a keeps the same timer on the same id.
export function notificationId(timerId: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < timerId.length; i++) {
    hash ^= timerId.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash & 0x7fffffff || 1
}

async function cancelPending(): Promise<void> {
  const [{ LocalNotifications }] = await loadPlugins()
  const { notifications } = await LocalNotifications.getPending()
  if (notifications.length > 0)
    await LocalNotifications.cancel({ notifications: notifications.map(({ id }) => ({ id })) })
}

async function scheduleRunning(timers: NotifiableTimer[]): Promise<void> {
  // A timer that ended in the last tick interval still counts: a past `at` is delivered right away.
  const due = timers.filter((t): t is NotifiableTimer & { endAt: number } => t.status === 'running' && t.endAt !== null)
  if (due.length === 0) return
  const [{ LocalNotifications }] = await loadPlugins()
  // schedule() would open the permission dialog itself; that is only asked for on a timer start.
  if ((await LocalNotifications.checkPermissions()).display !== 'granted') return
  await LocalNotifications.schedule({
    notifications: due.map((t) => ({
      id: notificationId(t.id),
      title: 'Foodly',
      body: t.label.trim() ? `${t.label.trim()} ist fertig` : 'Timer ist fertig',
      schedule: { at: new Date(t.endAt), allowWhileIdle: true },
      sound: 'default', // iOS is silent without a sound
    })),
  })
}

// Runs for the lifetime of a TimerProvider. `onBecameActive` runs before the cancel, synchronously in the event,
// so a timer that ended in the background is settled before the next tick could ring for it. `onActions` (Android):
// buttons tapped in a notification; `getAck` the last one of them that `getTimers` contains; `getRang` the timers the
// in-app alarm rang for; `onStart` once at the beginning, what the plugin knows of the timers of `owner`, and `isSettled`
// whether they contain that. The returned function's `keep`: the user stays signed in (see startAndroidTimers).
export function startTimerNotifications({
  owner,
  onStart,
  isSettled,
  getTimers,
  getAck,
  getRang,
  onBecameActive,
  onActions,
}: {
  owner: string
  onStart: (board: { timers: ShownTimer[] | null; actions: TimerAction[]; ack: number }) => void
  isSettled: () => boolean
  getTimers: () => NotifiableTimer[]
  getAck: () => number
  getRang: () => string[]
  onBecameActive: () => void
  onActions: (actions: TimerAction[]) => void
}): (keep?: boolean) => void {
  if (!isNative()) return () => {}
  const android = platform() === 'android'
  let disposed = false
  let handle: PluginListenerHandle | null = null

  // Leftovers from a previous run (the app was killed in the background), on Android from an app before #656.
  enqueue(cancelPending)
  const stopAndroid = startAndroidTimers({
    owner,
    onStart,
    getState: () => (isSettled() ? { timers: getTimers(), ack: getAck(), rang: getRang() } : null),
    onActions,
  })

  void loadPlugins()
    .then(async ([, { App }]) => {
      // A provider mounted after a sign-out in the background gets no event for the return, so read the state.
      const state = await App.getState()
      if (!disposed) active = state.isActive
      return App.addListener('appStateChange', ({ isActive: nowActive }) => {
        if (disposed) return
        active = nowActive
        if (nowActive) {
          onBecameActive()
          if (android) takeTimerActions()
          else enqueue(cancelPending)
        }
        if (android) {
          // Also without a change: a permission may have been granted, or a timer ended since the last tick.
          syncAndroidTimers()
        } else if (!nowActive) {
          enqueue(() => (disposed ? Promise.resolve() : scheduleRunning(getTimers())))
        }
      })
    })
    .then((h) => {
      if (disposed) void h.remove()
      else handle = h
    })
    .catch(() => {})

  return (keep = false) => {
    disposed = true
    void handle?.remove()
    stopAndroid(keep)
    // The plugin clears its own.
    if (android) return
    enqueue(async () => {
      await cancelPending()
      // Sign-out or user switch: no lock-screen notification may name the previous user's timers.
      const [{ LocalNotifications }] = await loadPlugins()
      await LocalNotifications.removeAllDeliveredNotifications()
    })
  }
}

let permissionRequest: Promise<unknown> | null = null

// On a timer start (E9): ask only while the user hasn't decided yet. Outside the queue, so an open dialog never
// holds back scheduling; the timer runs either way.
export function ensureNotificationPermission(): void {
  if (!isNative() || permissionRequest) return
  permissionRequest = loadPlugins()
    .then(async ([{ LocalNotifications }]) => {
      if ((await LocalNotifications.checkPermissions()).display !== 'prompt') return
      await LocalNotifications.requestPermissions()
      // The timer that asked has started long since.
      syncAndroidTimers()
    })
    .catch(() => {})
    .finally(() => {
      permissionRequest = null
    })
}

export function onNotificationTap(handler: () => void): () => void {
  if (!isNative()) return () => {}
  let disposed = false
  let handle: { remove: () => Promise<void> } | null = null
  const onTap = () => {
    if (!disposed) handler()
  }
  const listening =
    platform() === 'android'
      ? onAndroidTimerOpen(onTap)
      : loadPlugins().then(([{ LocalNotifications }]) =>
          LocalNotifications.addListener('localNotificationActionPerformed', onTap),
        )
  void listening
    .then((h) => {
      if (disposed) void h.remove()
      else handle = h
    })
    .catch(() => {})
  return () => {
    disposed = true
    void handle?.remove()
  }
}

export type NotificationHint = 'ok' | 'denied' | 'inexact'

// What the timer panel should warn about. Not in the scheduling queue: it may run any time the panel is open.
// `prompt` is not a problem yet: the next timer start asks (E9). Android reports a first refusal as
// `prompt-with-rationale`, and we never ask again after one, so that counts as off too.
export async function notificationHint(): Promise<NotificationHint> {
  if (!isNative()) return 'ok'
  try {
    const [{ LocalNotifications }] = await loadPlugins()
    const { display } = await LocalNotifications.checkPermissions()
    if (display === 'denied' || display === 'prompt-with-rationale') return 'denied'
    // Exact alarms are an Android setting; iOS always delivers on time.
    if (platform() !== 'android') return 'ok'
    const { exact_alarm } = await LocalNotifications.checkExactNotificationSetting()
    return exact_alarm === 'granted' ? 'ok' : 'inexact'
  } catch {
    return 'ok'
  }
}

// Opens Android's "Alarms & reminders" screen; resolves once the user is back.
export async function allowExactNotifications(): Promise<void> {
  if (!isNative() || platform() !== 'android') return
  try {
    const [{ LocalNotifications }] = await loadPlugins()
    await LocalNotifications.changeExactNotificationSetting()
  } catch {
    // Nothing to do: the next check shows the hint again.
  }
}

export function onForeground(handler: () => void): () => void {
  if (!isNative()) return () => {}
  let disposed = false
  let handle: PluginListenerHandle | null = null
  void loadPlugins()
    .then(([, { App }]) =>
      App.addListener('appStateChange', ({ isActive: nowActive }) => {
        if (nowActive && !disposed) handler()
      }),
    )
    .then((h) => {
      if (disposed) void h.remove()
      else handle = h
    })
    .catch(() => {})
  return () => {
    disposed = true
    void handle?.remove()
  }
}
