// The Android app's timer notifications (#656): one per running or paused timer, counting down, with „Pause“ and
// „Stopp“, from the app's own plugin (android/…/TimerNotifications.java). The plugin also rings at the end when the app
// is in the background. It gets all timers with every change; what was tapped in a notification comes back as actions,
// also from the time the app wasn't running. The plugin keeps an action until a sync acknowledges it (`ack`) and until
// then ignores our state of that timer, so an older state on its way there can't undo the tap.
// Web and iOS: no-ops, the plugin is never loaded.
import { platform } from './platform'
import { withBridgeTimeout } from './storage'
import type { ShownTimer, TimerAction } from './timerNotificationsPlugin'

export type { ShownTimer, TimerAction }

export type AndroidTimer = {
  id: string
  label: string
  status: 'running' | 'paused' | 'expired'
  endAt: number | null
  durationMs: number
  remainingMs: number
}

type Source = {
  owner: string
  // Once at the start, before anything else: what the plugin has of this user's timers. `timers` is null if it knows
  // nothing about them (first start, signed out since). It is on disk at once, our localStorage only seconds later.
  onStart: (board: { timers: ShownTimer[] | null; actions: TimerAction[]; ack: number }) => void
  // `ack`: the last action the timers already contain. `rang`: timers the in-app alarm rang for; for any other one that
  // has ended the plugin shows its message. Null until what onStart brought is part of the timers.
  getState: () => { timers: AndroidTimer[]; ack: number; rang: string[] } | null
  onActions: (actions: TimerAction[]) => void
}

let plugin: Promise<typeof import('./timerNotificationsPlugin')> | null = null
const loadPlugin = () => (plugin ??= import('./timerNotificationsPlugin'))

let source: Source | null = null
// One after the other, so that a sync never overtakes an earlier one or the clear of a sign-out.
let queue: Promise<unknown> = Promise.resolve()
function enqueue(op: () => Promise<unknown>): void {
  queue = queue.then(op).catch(() => {})
}

// A timer paused at its full duration hasn't been started, or it is a named one waiting for its next use: neither
// belongs in the notifications.
export function isShown(t: AndroidTimer): boolean {
  if (t.status === 'running') return t.endAt !== null
  return t.status === 'paused' && t.remainingMs > 0 && t.remainingMs < t.durationMs
}

const toShown = (t: AndroidTimer): ShownTimer => ({
  id: t.id,
  label: t.label,
  running: t.status === 'running',
  endAt: t.endAt ?? 0,
  remainingMs: t.status === 'running' ? 0 : Math.round(t.remainingMs),
  durationMs: t.durationMs,
})

async function send(owner: string, state: ReturnType<Source['getState']>): Promise<void> {
  if (!state) return
  const { timers, ack, rang } = state
  const { TimerNotifications } = await loadPlugin()
  await TimerNotifications.sync({
    owner,
    // A timer that rang a moment ago may still count as running here.
    timers: timers.filter((t) => isShown(t) && !rang.includes(t.id)).map(toShown),
    rang,
    ack,
  })
}

export function syncAndroidTimers(): void {
  if (platform() !== 'android') return
  enqueue(() => (source ? send(source.owner, source.getState()) : Promise.resolve()))
}

// A tap on a notification, also the one that started the app. Android only, called by onNotificationTap.
export async function onAndroidTimerOpen(handler: () => void): Promise<{ remove: () => Promise<void> }> {
  const { TimerNotifications } = await loadPlugin()
  return TimerNotifications.addListener('timerOpen', handler)
}

let lastSeen = 0

export function takeTimerActions(): void {
  if (platform() !== 'android') return
  enqueue(async () => {
    const { TimerNotifications } = await loadPlugin()
    const { actions } = await TimerNotifications.getBoard()
    const fresh = actions.filter((a) => a.seq > lastSeen)
    if (!source || fresh.length === 0) return
    lastSeen = fresh[fresh.length - 1].seq
    source.onActions(fresh)
  })
}

// The returned function takes `keep`: the user is still signed in, only on a page without timers („Datenschutz“). Then
// the notifications stay and the plugin rings.
export function startAndroidTimers(next: Source): (keep: boolean) => void {
  if (platform() !== 'android') return () => {}
  source = next
  lastSeen = Infinity
  let disposed = false
  let handle: { remove: () => Promise<void> } | null = null
  void loadPlugin()
    .then(({ TimerNotifications }) => TimerNotifications.addListener('timerAction', takeTimerActions))
    .then((h) => {
      if (disposed) void h.remove()
      else handle = h
    })
    .catch(() => {})
  enqueue(async () => {
    // Without an answer the timers go on without the plugin: they must tick and ring in the app in any case.
    const board = await withBridgeTimeout(
      loadPlugin().then(({ TimerNotifications }) => TimerNotifications.getBoard()),
      'TimerNotifications',
    ).catch(() => null)
    if (disposed) return
    lastSeen = board?.seq ?? 0
    const ours = board !== null && board.owner === next.owner
    next.onStart({ timers: ours ? board.timers : null, actions: ours ? board.actions : [], ack: lastSeen })
  })
  return (keep) => {
    disposed = true
    void handle?.remove()
    if (source === next) source = null
    // Sign-out or user switch: no notification may name the previous user's timers.
    if (!keep) return clearAndroidTimers()
    // A sync still waiting no longer finds its source, so the last state goes along.
    const last = next.getState()
    enqueue(() => send(next.owner, last))
    enqueue(async () => {
      const { TimerNotifications } = await loadPlugin()
      await TimerNotifications.detach()
    })
  }
}

export function clearAndroidTimers(): void {
  if (platform() !== 'android') return
  enqueue(async () => {
    const { TimerNotifications } = await loadPlugin()
    await TimerNotifications.clear()
  })
}
