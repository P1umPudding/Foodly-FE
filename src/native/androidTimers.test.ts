import type { AndroidTimer, TimerAction } from './androidTimers'

const m = vi.hoisted(() => {
  const state = {
    actions: [] as TimerAction[],
    board: {} as { owner?: string; timers?: unknown[] },
    listeners: {} as Record<string, () => void>,
    appHandler: null as null | ((e: { isActive: boolean }) => void),
    display: 'granted',
    calls: [] as string[],
  }
  const handle = { remove: vi.fn(() => Promise.resolve()) }
  const TimerNotifications = {
    sync: vi.fn((_: { timers: unknown[]; rang: string[]; ack: number }) => {
      state.calls.push('sync')
      return Promise.resolve()
    }),
    getBoard: vi.fn(() =>
      Promise.resolve({
        timers: [],
        ...state.board,
        seq: state.actions[state.actions.length - 1]?.seq ?? 0,
        actions: [...state.actions],
      }),
    ),
    detach: vi.fn(() => {
      state.calls.push('detach')
      return Promise.resolve()
    }),
    clear: vi.fn(() => {
      state.calls.push('clear')
      return Promise.resolve()
    }),
    addListener: vi.fn((event: string, handler: () => void) => {
      state.listeners[event] = handler
      return Promise.resolve(handle)
    }),
  }
  const LocalNotifications = {
    getPending: vi.fn(() => Promise.resolve({ notifications: [{ id: 7 }] })),
    cancel: vi.fn(() => Promise.resolve()),
    schedule: vi.fn(() => Promise.resolve()),
    checkPermissions: vi.fn(() => Promise.resolve({ display: state.display })),
    requestPermissions: vi.fn(() => Promise.resolve({ display: 'granted' })),
    removeAllDeliveredNotifications: vi.fn(() => Promise.resolve()),
  }
  const App = {
    getState: vi.fn(() => Promise.resolve({ isActive: true })),
    addListener: vi.fn((_: string, fn: (e: { isActive: boolean }) => void) => {
      state.appHandler = fn
      return Promise.resolve(handle)
    }),
  }
  return { state, handle, TimerNotifications, LocalNotifications, App }
})

vi.mock('./timerNotificationsPlugin', () => ({ TimerNotifications: m.TimerNotifications }))
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: m.LocalNotifications }))
vi.mock('@capacitor/app', () => ({ App: m.App }))

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const END = 1_800_000_000_000

const timer = (over: Partial<AndroidTimer>): AndroidTimer => ({
  id: 'a',
  label: 'Nudeln',
  status: 'running',
  endAt: END,
  durationMs: 600_000,
  remainingMs: 300_000,
  ...over,
})
const action = (seq: number, over: Partial<TimerAction> = {}): TimerAction => ({
  seq,
  id: 'a',
  kind: 'pause',
  endAt: 0,
  remainingMs: 1000,
  ...over,
})

async function start(timers: AndroidTimer[] = [], ack = 0) {
  vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
  vi.resetModules()
  const notifications = await import('./timerNotifications')
  const { syncAndroidTimers } = await import('./androidTimers')
  const onActions = vi.fn<(actions: TimerAction[]) => void>()
  const onBecameActive = vi.fn()
  const onStart = vi.fn()
  const state = { timers, ack, rang: [] as string[], settled: true }
  const stop = notifications.startTimerNotifications({
    owner: '1',
    onStart,
    isSettled: () => state.settled,
    getTimers: () => state.timers,
    getAck: () => state.ack,
    getRang: () => state.rang,
    onBecameActive,
    onActions,
  })
  await flush()
  return { ...notifications, syncAndroidTimers, state, stop, onStart, onActions, onBecameActive }
}

beforeEach(() => {
  Object.assign(m.state, {
    actions: [],
    board: { owner: '1' },
    listeners: {},
    appHandler: null,
    display: 'granted',
    calls: [],
  })
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Android timer notifications', () => {
  it('hands over running timers and those paused on the way, and names those that rang', async () => {
    const { syncAndroidTimers, state } = await start(
      [
        timer({ id: 'run' }),
        timer({ id: 'pause', status: 'paused', endAt: null, remainingMs: 1234.4 }),
        timer({ id: 'unstarted', status: 'paused', endAt: null, remainingMs: 600_000 }),
        timer({ id: 'over', status: 'expired', endAt: null, remainingMs: 0 }),
        // Rang in this very tick, the state follows.
        timer({ id: 'rang' }),
      ],
      3,
    )
    state.rang = ['rang']
    syncAndroidTimers()
    await flush()
    expect(m.TimerNotifications.sync).toHaveBeenLastCalledWith({
      owner: '1',
      timers: [
        { id: 'run', label: 'Nudeln', running: true, endAt: END, remainingMs: 0, durationMs: 600_000 },
        { id: 'pause', label: 'Nudeln', running: false, endAt: 0, remainingMs: 1234, durationMs: 600_000 },
      ],
      rang: ['rang'],
      ack: 3,
    })
  })

  it('updates on the way out and back in, and leaves the alarm to the plugin', async () => {
    const { onBecameActive } = await start([timer({})])
    m.state.appHandler!({ isActive: false })
    await flush()
    expect(m.TimerNotifications.sync).toHaveBeenCalledTimes(1)
    m.state.appHandler!({ isActive: true })
    await flush()
    expect(onBecameActive).toHaveBeenCalledTimes(1)
    expect(m.TimerNotifications.sync).toHaveBeenCalledTimes(2)
    expect(m.LocalNotifications.schedule).not.toHaveBeenCalled()
  })

  it('cancels what an app from before the plugin had scheduled', async () => {
    await start()
    expect(m.LocalNotifications.cancel).toHaveBeenCalledWith({ notifications: [{ id: 7 }] })
  })

  it('fetches the actions from before the start, on the event and on return, each one once', async () => {
    m.state.actions = [action(4), action(5, { kind: 'stop' })]
    const { onStart, onActions } = await start()
    expect(onStart.mock.calls).toEqual([[{ timers: [], actions: [action(4), action(5, { kind: 'stop' })], ack: 5 }]])

    // Not acknowledged yet, so the plugin still lists the old ones.
    m.state.actions.push(action(6, { id: 'b' }))
    m.state.listeners.timerAction()
    await flush()
    expect(onActions).toHaveBeenLastCalledWith([action(6, { id: 'b' })])

    m.state.actions = [action(7)]
    m.state.appHandler!({ isActive: false })
    m.state.appHandler!({ isActive: true })
    await flush()
    expect(onActions).toHaveBeenLastCalledWith([action(7)])
    expect(onActions).toHaveBeenCalledTimes(2)
  })

  it("doesn't hand over another user's timers, only passes their actions by", async () => {
    m.state.board = { owner: '2', timers: [{ id: 'x' }] }
    m.state.actions = [action(4)]
    const { onStart } = await start()
    expect(onStart).toHaveBeenCalledWith({ timers: null, actions: [], ack: 4 })
  })

  it('starts without the plugin state if that fails', async () => {
    m.TimerNotifications.getBoard.mockRejectedValueOnce(new Error('boom'))
    const { onStart } = await start()
    expect(onStart).toHaveBeenCalledWith({ timers: null, actions: [], ack: 0 })
  })

  it('sends nothing before the timers contain the start', async () => {
    const { syncAndroidTimers, state } = await start([timer({})])
    state.settled = false
    syncAndroidTimers()
    await flush()
    expect(m.TimerNotifications.sync).not.toHaveBeenCalled()
  })

  it('keeps the notifications of a user who stays signed in', async () => {
    const { stop } = await start([timer({})])
    stop(true)
    await flush()
    // With the last state, which may not have been sent yet.
    expect(m.state.calls).toEqual(['sync', 'detach'])
    expect(m.TimerNotifications.sync).toHaveBeenLastCalledWith(
      expect.objectContaining({ timers: [expect.objectContaining({ id: 'a' })] }),
    )
    expect(m.LocalNotifications.removeAllDeliveredNotifications).not.toHaveBeenCalled()
  })

  it('clears everything on sign-out, after a sync still on its way', async () => {
    const { stop, syncAndroidTimers, onActions } = await start([timer({})])
    let finishSync = () => {}
    m.TimerNotifications.sync.mockImplementationOnce(() => {
      return new Promise<void>((resolve) => {
        finishSync = () => {
          m.state.calls.push('sync')
          resolve()
        }
      })
    })
    syncAndroidTimers()
    await flush()
    stop()
    // The unmounted provider's late calls no longer reach the plugin.
    syncAndroidTimers()
    m.state.actions = [action(1)]
    m.state.listeners.timerAction()
    await flush()
    expect(m.state.calls).toEqual([])
    finishSync()
    await flush()
    expect(m.state.calls).toEqual(['sync', 'clear'])
    expect(onActions).not.toHaveBeenCalled()
    expect(m.handle.remove).toHaveBeenCalled()
  })

  it('shows the timer that asked for the permission once it is granted', async () => {
    const { ensureNotificationPermission } = await start([timer({})])
    ensureNotificationPermission()
    await flush()
    expect(m.TimerNotifications.sync).not.toHaveBeenCalled()
    m.state.display = 'prompt'
    ensureNotificationPermission()
    await flush()
    expect(m.LocalNotifications.requestPermissions).toHaveBeenCalledTimes(1)
    expect(m.TimerNotifications.sync).toHaveBeenCalledTimes(1)
  })

  it('reports a tap on a notification until stopped', async () => {
    const { onNotificationTap } = await start()
    const onTap = vi.fn()
    const stop = onNotificationTap(onTap)
    await flush()
    m.state.listeners.timerOpen()
    expect(onTap).toHaveBeenCalledTimes(1)
    stop()
    m.state.listeners.timerOpen()
    expect(onTap).toHaveBeenCalledTimes(1)
  })

  it('goes on after a failed call', async () => {
    const { syncAndroidTimers } = await start([timer({})])
    m.TimerNotifications.sync.mockRejectedValueOnce(new Error('boom'))
    syncAndroidTimers()
    syncAndroidTimers()
    await flush()
    expect(m.TimerNotifications.sync).toHaveBeenCalledTimes(2)
  })
})
