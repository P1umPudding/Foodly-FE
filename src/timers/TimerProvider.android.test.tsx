// The provider with the Android app's timer plugin (#656): what the notifications get to see and what comes back.
import { act, cleanup, render } from '@testing-library/react'
import { foodly } from '../api'
import type { ShownTimer, TimerAction } from '../native/timerNotificationsPlugin'
import { startAlarm } from './alarm'
import { TimerProvider, useTimers } from './TimerProvider'

type Sync = { owner: string; timers: ShownTimer[]; rang: string[]; ack: number }

const m = vi.hoisted(() => ({
  actions: [] as unknown[],
  // What the plugin has on disk; null: nothing yet.
  board: null as null | 'hangs' | { owner: string; timers: unknown[] },
  calls: [] as string[],
  seq: 0,
  syncs: [] as unknown[],
  tapped: null as null | (() => void),
  setActive: null as null | ((e: { isActive: boolean }) => void),
}))
const handle = { remove: () => Promise.resolve() }
vi.mock('../native/timerNotificationsPlugin', () => ({
  TimerNotifications: {
    sync: (options: Sync) => {
      m.syncs.push(options)
      m.board = { owner: options.owner, timers: options.timers }
      m.actions = (m.actions as TimerAction[]).filter((a) => a.seq > options.ack)
      return Promise.resolve()
    },
    getBoard: () => {
      if (m.board === 'hangs') return new Promise(() => {})
      m.seq = (m.actions as TimerAction[])[m.actions.length - 1]?.seq ?? m.seq
      return Promise.resolve({
        owner: m.board?.owner,
        timers: m.board?.timers ?? [],
        seq: m.seq,
        actions: [...m.actions],
      })
    },
    detach: () => Promise.resolve(void m.calls.push('detach')),
    clear: () => {
      m.board = null
      return Promise.resolve(void m.calls.push('clear'))
    },
    addListener: (event: string, handler: () => void) => {
      if (event === 'timerAction') m.tapped = handler
      return Promise.resolve(handle)
    },
  },
}))
vi.mock('@capacitor/app', () => ({
  App: {
    getState: () => Promise.resolve({ isActive: true }),
    addListener: (_: string, handler: (e: { isActive: boolean }) => void) => {
      m.setActive = handler
      return Promise.resolve(handle)
    },
  },
}))
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    getPending: () => Promise.resolve({ notifications: [] }),
    checkPermissions: () => Promise.resolve({ display: 'granted' }),
    removeAllDeliveredNotifications: () => Promise.resolve(),
  },
}))
vi.mock('./alarm')

const NOW = 1_800_000_000_000
const MIN = 60_000
const KEY = 'foodly.timers.v1:1'

let api: ReturnType<typeof useTimers>
function Grab() {
  api = useTimers()
  return null
}

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const lastSync = () => m.syncs[m.syncs.length - 1] as Sync
const byId = (id: string) => api.timers.find((t) => t.id === id)

async function open() {
  render(
    <TimerProvider userId={1 as never}>
      <Grab />
    </TimerProvider>,
  )
  await settle()
  await settle()
}

function store(...timers: object[]) {
  localStorage.setItem(KEY, JSON.stringify(timers.map((t) => ({ durationMs: 10 * MIN, remainingMs: 0, ...t }))))
}

const shown = (over: Partial<ShownTimer>): ShownTimer => ({
  id: 'a',
  label: 'Nudeln',
  running: true,
  endAt: 0,
  remainingMs: 0,
  durationMs: 10 * MIN,
  ...over,
})

async function tap(...actions: TimerAction[]) {
  m.actions.push(...actions)
  m.tapped!()
  await settle()
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
  Object.assign(m, { actions: [], syncs: [], board: null, calls: [], seq: 0 })
  localStorage.clear()
  vi.mocked(startAlarm).mockClear()
})

afterEach(async () => {
  cleanup()
  await settle()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('TimerProvider with Android timer notifications', () => {
  it('sends a sync for start, pause, resume and removal, but none for a tick', async () => {
    await open()
    act(() => api.add({ label: 'Nudeln', durationMs: 5 * MIN }))
    await settle()
    const { id } = api.timers[0]
    expect(lastSync().timers).toEqual([
      { id, label: 'Nudeln', running: true, endAt: NOW + 5 * MIN, remainingMs: 0, durationMs: 5 * MIN },
    ])
    const count = m.syncs.length
    await settle(MIN)
    expect(m.syncs).toHaveLength(count)

    act(() => api.pause(id))
    await settle()
    expect(lastSync().timers).toEqual([
      { id, label: 'Nudeln', running: false, endAt: 0, remainingMs: 4 * MIN, durationMs: 5 * MIN },
    ])
    act(() => api.resume(id))
    await settle()
    expect(lastSync().timers[0]).toMatchObject({ running: true, endAt: NOW + 5 * MIN })
    act(() => api.remove(id))
    await settle()
    expect(lastSync()).toMatchObject({ timers: [], rang: [] })
  })

  it('takes over pause, resume and stop from the notification and acknowledges them', async () => {
    await open()
    act(() => api.add({ label: '', durationMs: 5 * MIN }))
    await settle()
    const { id } = api.timers[0]
    await tap({ seq: 1, id, kind: 'pause', endAt: 0, remainingMs: 3 * MIN })
    expect(byId(id)).toMatchObject({ status: 'paused', remainingMs: 3 * MIN, endAt: null })
    expect(lastSync()).toMatchObject({ ack: 1, timers: [{ id, running: false, remainingMs: 3 * MIN }] })

    await tap({ seq: 2, id, kind: 'resume', endAt: NOW + 7 * MIN, remainingMs: 0 })
    expect(byId(id)).toMatchObject({ status: 'running', endAt: NOW + 7 * MIN })
    await tap({ seq: 3, id, kind: 'stop', endAt: 0, remainingMs: 0 })
    expect(api.timers).toEqual([])
    expect(lastSync()).toMatchObject({ ack: 3, timers: [] })
    expect(m.actions).toEqual([])
    await settle(10 * MIN)
    expect(startAlarm).not.toHaveBeenCalled()
  })

  it('takes over what was tapped while the app was closed, in order', async () => {
    store(
      { id: 'a', label: 'Reis', status: 'running', endAt: NOW - 5 * MIN },
      { id: 'b', label: 'Ei', status: 'running', endAt: NOW + 5 * MIN },
      { id: 'c', label: 'Brot', status: 'paused', endAt: null, remainingMs: MIN },
    )
    m.actions = [
      { seq: 8, id: 'a', kind: 'pause', endAt: 0, remainingMs: 2 * MIN },
      { seq: 9, id: 'b', kind: 'stop', endAt: 0, remainingMs: 0 },
      { seq: 10, id: 'c', kind: 'resume', endAt: NOW - 1, remainingMs: 0 },
      { seq: 11, id: 'a', kind: 'resume', endAt: NOW + MIN, remainingMs: 0 },
    ]
    m.board = { owner: '1', timers: [shown({ id: 'a', label: 'Reis', endAt: NOW + MIN })] }
    await open()
    expect(api.timers.map((t) => t.id)).toEqual(['a', 'c'])
    expect(byId('a')).toMatchObject({ status: 'running', endAt: NOW + MIN })
    // Rang as a notification already.
    expect(byId('c')).toMatchObject({ status: 'expired' })
    expect(lastSync().ack).toBe(11)
    await settle(500)
    expect(startAlarm).not.toHaveBeenCalled()
  })

  it('keeps an unnamed timer over a restart as long as its notification is there', async () => {
    store(
      { id: 'on', label: '', status: 'running', endAt: NOW + MIN },
      { id: 'over', label: '', status: 'running', endAt: NOW - MIN },
      // Seems over, but was paused in time.
      { id: 'held', label: '', status: 'running', endAt: NOW - MIN },
    )
    m.actions = [{ seq: 1, id: 'held', kind: 'pause', endAt: 0, remainingMs: 2 * MIN }]
    m.board = {
      owner: '1',
      timers: [
        shown({ id: 'on', label: '', endAt: NOW + MIN }),
        shown({ id: 'held', label: '', running: false, remainingMs: 2 * MIN }),
      ],
    }
    await open()
    expect(api.timers.map((t) => [t.id, t.status, t.remainingMs])).toEqual([
      ['on', 'running', MIN],
      ['held', 'paused', 2 * MIN],
    ])
    const kept = JSON.parse(localStorage.getItem(KEY)!) as { id: string }[]
    expect(kept.map((t) => t.id)).toEqual(['on', 'held'])
  })

  it('trusts the notifications over a localStorage that missed the last seconds', async () => {
    store(
      // Stopped, taken over and acknowledged, but not on disk here.
      { id: 'stopped', label: '', status: 'running', endAt: NOW + MIN },
      { id: 'stopped-named', label: 'Reis', status: 'running', endAt: NOW + MIN },
      { id: 'paused', label: 'Ei', status: 'running', endAt: NOW + MIN },
      { id: 'started', label: 'Brot', status: 'paused', endAt: null, remainingMs: 10 * MIN },
      { id: 'idle', label: 'Tee', status: 'paused', endAt: null, remainingMs: 10 * MIN },
    )
    m.board = {
      owner: '1',
      timers: [
        shown({ id: 'paused', label: 'Ei', running: false, remainingMs: 2 * MIN }),
        shown({ id: 'started', label: 'Brot', endAt: NOW + 9 * MIN }),
        shown({ id: 'new', label: '', endAt: NOW + 4 * MIN, durationMs: 5 * MIN }),
        // Its alarm is about to come, or the next sync brings the message.
        shown({ id: 'over', label: '', endAt: NOW - 1 }),
      ],
    }
    await open()
    expect(api.timers.map((t) => [t.id, t.status, t.remainingMs])).toEqual([
      ['stopped-named', 'paused', 10 * MIN],
      ['paused', 'paused', 2 * MIN],
      ['started', 'running', 9 * MIN],
      ['idle', 'paused', 10 * MIN],
      ['new', 'running', 4 * MIN],
    ])
    expect(byId('new')!.durationMs).toBe(5 * MIN)
    expect(lastSync().timers.map((t) => t.id)).toEqual(['paused', 'started', 'new'])
    await settle(2 * MIN)
    expect(startAlarm).not.toHaveBeenCalled()
  })

  it('neither rings nor sends anything before it knows the notifications, and goes on if they never answer', async () => {
    store({ id: 'a', label: 'Reis', status: 'running', endAt: NOW + 1000 })
    m.board = 'hangs'
    await open()
    await settle(2000)
    expect(startAlarm).not.toHaveBeenCalled()
    expect(m.syncs).toEqual([])
    await settle(2000)
    await settle(500)
    expect(startAlarm).toHaveBeenCalledTimes(1)
    expect(lastSync()).toMatchObject({ rang: ['a'] })
  })

  it("keeps the stored timers when the plugin has none or another user's", async () => {
    store({ id: 'a', label: 'Reis', status: 'running', endAt: NOW + MIN })
    m.board = { owner: '2', timers: [shown({ id: 'x', endAt: NOW + MIN })] }
    m.actions = [{ seq: 3, id: 'a', kind: 'stop', endAt: 0, remainingMs: 0 }]
    await open()
    expect(api.timers.map((t) => [t.id, t.status])).toEqual([['a', 'running']])
    expect(lastSync()).toMatchObject({ owner: '1', ack: 3 })
  })

  it('keeps the notifications while a signed-in user is on a page without timers', async () => {
    vi.spyOn(foodly.auth, 'session').mockReturnValue({ userId: 1 })
    await open()
    act(() => api.add({ label: '', durationMs: 5 * MIN }))
    await settle()
    cleanup()
    await settle()
    expect(m.calls).toEqual(['detach'])
    // Only the plugin still knows it.
    localStorage.clear()
    await open()
    expect(api.timers).toMatchObject([{ status: 'running', endAt: NOW + 5 * MIN }])
    vi.restoreAllMocks()
  })

  it('clears the notifications on sign-out', async () => {
    vi.spyOn(foodly.auth, 'session').mockReturnValue(null)
    await open()
    cleanup()
    await settle()
    expect(m.calls).toEqual(['clear'])
    vi.restoreAllMocks()
  })

  it('reports a timer it rang for, until that one starts again', async () => {
    await open()
    act(() => api.add({ label: 'Nudeln', durationMs: MIN }))
    await settle(MIN + 500)
    const { id } = api.timers[0]
    expect(startAlarm).toHaveBeenCalledTimes(1)
    expect(lastSync()).toMatchObject({ timers: [], rang: [id] })
    act(() => api.restart(id))
    await settle()
    expect(lastSync()).toMatchObject({ timers: [{ id, running: true }], rang: [] })
  })

  it('leaves a timer that ended while the app was away to the plugin', async () => {
    await open()
    act(() => api.add({ label: 'Nudeln', durationMs: MIN }))
    await settle()
    act(() => m.setActive!({ isActive: false }))
    // JS stood still, the alarm hasn't come yet.
    vi.setSystemTime(NOW + 5 * MIN)
    act(() => m.setActive!({ isActive: true }))
    await settle(500)
    expect(api.timers[0].status).toBe('expired')
    expect(lastSync()).toMatchObject({ timers: [], rang: [] })
    expect(startAlarm).not.toHaveBeenCalled()
  })

  it('stays silent for a timer that ends during a background tick', async () => {
    await open()
    act(() => api.add({ label: 'Nudeln', durationMs: MIN }))
    await settle()
    act(() => m.setActive!({ isActive: false }))
    await settle(MIN + 500)
    expect(lastSync()).toMatchObject({ timers: [], rang: [] })
    expect(startAlarm).not.toHaveBeenCalled()
    act(() => m.setActive!({ isActive: true }))
  })
})
