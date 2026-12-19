import { act, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import { resetSessionEnd } from '../api/auth'
import { RedirectIfSignedIn, RequireAuth, ShellLayout } from '../components/shell/RequireAuth'
import { jsonResponse, seedSession } from '../test/auth'
import { ensureNotificationPermission } from '../native/timerNotifications'
import { startAlarm, stopAlarm } from './alarm'
import { TimerProvider, useTimers } from './TimerProvider'

const toast = vi.hoisted(() =>
  Object.assign(
    vi.fn(() => 'toast-1'),
    { dismiss: vi.fn() },
  ),
)
vi.mock('@postxl/ui-components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@postxl/ui-components')>()),
  toast,
}))
vi.mock('./alarm')
const native = vi.hoisted(() => ({
  active: true,
  stop: vi.fn(),
  onBecameActive: null as null | (() => void),
}))
vi.mock('../native/timerNotifications', () => ({
  isActive: () => native.active,
  ensureNotificationPermission: vi.fn(),
  startTimerNotifications: vi.fn(({ onBecameActive }: { onBecameActive: () => void }) => {
    native.onBecameActive = onBecameActive
    return native.stop
  }),
}))
vi.mock('../components/shell/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const LEGACY_KEY = 'foodly.timers.v1'
const MIN = 60_000

let api: ReturnType<typeof useTimers>

function TimerList() {
  api = useTimers()
  return (
    <ul aria-label="timers">
      {api.timers.map((t) => (
        <li key={t.id}>
          {t.label} {t.status} {t.remainingMs}
        </li>
      ))}
    </ul>
  )
}

const timerItems = () => screen.getByRole('list', { name: 'timers' }).querySelectorAll('li')

function stored(label: string, fields: Partial<{ status: string; endAt: number | null; remainingMs: number }> = {}) {
  return {
    id: `id-${label}`,
    label,
    durationMs: 10 * MIN,
    status: 'paused',
    endAt: null,
    remainingMs: 5 * MIN,
    ...fields,
  }
}

afterEach(() => {
  native.active = true
  native.onBecameActive = null
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  localStorage.clear()
  resetSessionEnd()
})

describe('TimerProvider storage', () => {
  it('adopts the legacy timers for the first signed-in user and removes the old key', () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify([stored('Reis')]))
    render(
      <StrictMode>
        <TimerProvider userId={1}>
          <TimerList />
        </TimerProvider>
      </StrictMode>,
    )
    expect(timerItems()[0].textContent).toBe(`Reis paused ${5 * MIN}`)
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull()
    expect(JSON.parse(localStorage.getItem(`${LEGACY_KEY}:1`)!)).toEqual([stored('Reis')])
  })

  it('keeps timers already stored for the user and drops the legacy entry', () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify([stored('Reis')]))
    localStorage.setItem(`${LEGACY_KEY}:1`, JSON.stringify([stored('Nudeln')]))
    render(
      <TimerProvider userId={1}>
        <TimerList />
      </TimerProvider>,
    )
    expect([...timerItems()].map((li) => li.textContent)).toEqual([`Nudeln paused ${5 * MIN}`])
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull()
  })

  it('without a user loads nothing, writes nothing and leaves the legacy entry alone', () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify([stored('Reis')]))
    render(
      <TimerProvider userId={null}>
        <TimerList />
      </TimerProvider>,
    )
    act(() => api.add({ label: 'Tee', durationMs: 3 * MIN }))
    expect(timerItems()).toHaveLength(1)
    expect(localStorage.getItem(LEGACY_KEY)).not.toBeNull()
    expect(Object.keys(localStorage)).toEqual([LEGACY_KEY])
  })

  it('keeps a paused timer paused with its full time across a reload (#753)', () => {
    const first = render(
      <TimerProvider userId={1}>
        <TimerList />
      </TimerProvider>,
    )
    act(() => api.add({ label: 'Ei', durationMs: 10 * MIN, paused: true }))
    first.unmount()
    render(
      <TimerProvider userId={1}>
        <TimerList />
      </TimerProvider>,
    )
    expect(timerItems()[0].textContent).toBe(`Ei paused ${10 * MIN}`)
  })

  it('restores a running timer with the time left until endAt', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000_000)
    localStorage.setItem(
      `${LEGACY_KEY}:1`,
      JSON.stringify([stored('Nudeln', { status: 'running', endAt: 1_000_000 + 7 * MIN, remainingMs: 0 })]),
    )
    render(
      <TimerProvider userId={1}>
        <TimerList />
      </TimerProvider>,
    )
    expect(timerItems()[0].textContent).toBe(`Nudeln running ${7 * MIN}`)
  })

  it('silences a ringing alarm and dismisses its toast on unmount', () => {
    vi.useFakeTimers()
    const { unmount } = render(
      <TimerProvider userId={1}>
        <TimerList />
      </TimerProvider>,
    )
    act(() => api.add({ label: 'Ei', durationMs: 1000 }))
    expect(startAlarm).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(startAlarm).toHaveBeenCalledTimes(1)
    const id = vi.mocked(startAlarm).mock.calls[0][0]
    expect(stopAlarm).not.toHaveBeenCalled()
    unmount()
    expect(stopAlarm).toHaveBeenCalledWith(id)
    expect(toast.dismiss).toHaveBeenCalledWith('toast-1')
  })
})

describe('timers per signed-in user', () => {
  function spyCatalogs() {
    vi.spyOn(foodly, 'me').mockResolvedValue({ id: 1, name: 'Kim', profilePicture: null })
    vi.spyOn(foodly, 'listTags').mockResolvedValue([])
    vi.spyOn(foodly, 'getUsers').mockResolvedValue([])
    vi.spyOn(foodly, 'listIngredients').mockResolvedValue([])
    vi.spyOn(foodly, 'listCategories').mockResolvedValue([])
  }

  function renderApp() {
    render(
      <MemoryRouter useTransitions={false} initialEntries={['/recipes']}>
        <Routes>
          <Route element={<RedirectIfSignedIn />}>
            <Route path="/login" element={<p>login</p>} />
          </Route>
          <Route element={<RequireAuth />}>
            <Route element={<ShellLayout />}>
              <Route path="*" element={<TimerList />} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>,
    )
  }

  // Like a sign-in in another tab: src/api learns about the stored session from the storage event.
  function signInAs(userId: number) {
    act(() => {
      seedSession({ userId })
      window.dispatchEvent(new StorageEvent('storage', { key: 'foodly.auth' }))
    })
  }

  async function signOut() {
    await act(() => foodly.auth.signOut())
    expect(await screen.findByText('login')).toBeTruthy()
  }

  it("shows each user only their own timers, and the first user's again after switching back", async () => {
    // Only Date is faked: the remaining time after switching back must come from endAt, not from ticks. Switched
    // directly (as in another tab): a sign-out drops the timers (#502, next case).
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000_000)
    spyCatalogs()
    signInAs(1)
    renderApp()
    await screen.findByRole('list', { name: 'timers' })
    act(() => api.add({ label: 'Nudeln', durationMs: 10 * MIN }))
    expect(timerItems()[0].textContent).toBe(`Nudeln running ${10 * MIN}`)

    signInAs(2)
    await waitFor(() => expect(timerItems()).toHaveLength(0))

    vi.setSystemTime(1_000_000 + 3 * MIN)
    signInAs(1)
    await waitFor(() => expect(timerItems()[0]?.textContent).toBe(`Nudeln running ${7 * MIN}`))
  })

  it('drops the timers on sign-out (#502)', async () => {
    spyCatalogs()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(204))
    signInAs(1)
    renderApp()
    await screen.findByRole('list', { name: 'timers' })
    act(() => api.add({ label: 'Nudeln', durationMs: 10 * MIN }))

    await signOut()
    expect(localStorage.getItem('foodly.timers.v1:1')).toBeNull()
    signInAs(1)
    await screen.findByRole('list', { name: 'timers' })
    expect(timerItems()).toHaveLength(0)
  })

  it('stops a ringing alarm on sign-out', async () => {
    spyCatalogs()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(204))
    signInAs(1)
    renderApp()
    await screen.findByRole('list', { name: 'timers' })
    act(() => api.add({ label: 'Ei', durationMs: 50 }))
    await waitFor(() => expect(startAlarm).toHaveBeenCalled(), { timeout: 3000 })
    const id = vi.mocked(startAlarm).mock.calls[0][0]
    await signOut()
    expect(stopAlarm).toHaveBeenCalledWith(id)
    expect(toast.dismiss).toHaveBeenCalledWith('toast-1')
  })

  it('swaps the timers when another user signs in directly, as in another tab', async () => {
    spyCatalogs()
    signInAs(1)
    renderApp()
    await screen.findByRole('list', { name: 'timers' })
    act(() => api.add({ label: 'Ei', durationMs: 50 }))
    await waitFor(() => expect(startAlarm).toHaveBeenCalled(), { timeout: 3000 })
    const id = vi.mocked(startAlarm).mock.calls[0][0]

    signInAs(2)
    await waitFor(() => expect(timerItems()).toHaveLength(0))
    expect(stopAlarm).toHaveBeenCalledWith(id)
    expect(toast.dismiss).toHaveBeenCalledWith('toast-1')
    expect(JSON.parse(localStorage.getItem('foodly.timers.v1:1')!)).toHaveLength(1)
  })
})

describe('TimerProvider in the background (native app)', () => {
  function renderTimers() {
    vi.useFakeTimers()
    return render(
      <TimerProvider userId={1}>
        <TimerList />
      </TimerProvider>,
    )
  }

  it('expires a timer that ends during a background tick without alarm or toast', () => {
    renderTimers()
    act(() => api.add({ label: 'Ei', durationMs: 1000 }))
    native.active = false
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(timerItems()[0].textContent).toBe('Ei expired 0')
    native.active = true
    act(() => native.onBecameActive!())
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(startAlarm).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })

  it('expires a timer whose end passed while JS was suspended, before the next tick can ring', () => {
    renderTimers()
    act(() => api.add({ label: 'Ei', durationMs: 1000 }))
    vi.setSystemTime(Date.now() + 5000)
    act(() => native.onBecameActive!())
    expect(timerItems()[0].textContent).toBe('Ei expired 0')
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(startAlarm).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })

  it('leaves a timer that is still running on return alone and rings it in the foreground', () => {
    renderTimers()
    act(() => api.add({ label: 'Ei', durationMs: 10_000 }))
    act(() => native.onBecameActive!())
    expect(timerItems()[0].textContent).toContain('Ei running')
    act(() => {
      vi.advanceTimersByTime(10_500)
    })
    expect(startAlarm).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('creates a paused timer at its full duration that never rings until started (#753)', () => {
    renderTimers()
    act(() => api.add({ label: 'Ei', durationMs: 10_000, paused: true }))
    expect(timerItems()[0].textContent).toBe('Ei paused 10000')
    expect(api.timers[0].endAt).toBeNull()
    expect(api.nextRemainingMs).toBeNull()
    act(() => {
      vi.advanceTimersByTime(20_000)
    })
    expect(timerItems()[0].textContent).toBe('Ei paused 10000')
    expect(startAlarm).not.toHaveBeenCalled()
    // Audio and notifications are unlocked by the creating gesture already.
    expect(ensureNotificationPermission).toHaveBeenCalledTimes(1)

    act(() => api.resume(api.timers[0].id))
    expect(timerItems()[0].textContent).toBe('Ei running 10000')
    act(() => {
      vi.advanceTimersByTime(10_500)
    })
    expect(startAlarm).toHaveBeenCalledTimes(1)
  })

  it('still starts a timer right away without the option', () => {
    renderTimers()
    act(() => api.add({ label: 'Ei', durationMs: 10_000 }))
    expect(timerItems()[0].textContent).toContain('Ei running')
  })

  it('asks for notification permission whenever a timer starts', () => {
    renderTimers()
    act(() => api.add({ label: 'Ei', durationMs: 10_000 }))
    const id = api.timers[0].id
    act(() => api.pause(id))
    expect(ensureNotificationPermission).toHaveBeenCalledTimes(1)
    act(() => api.resume(id))
    act(() => api.restart(id))
    expect(ensureNotificationPermission).toHaveBeenCalledTimes(3)
  })

  it('stops the notifications on unmount (sign-out)', () => {
    const { unmount } = renderTimers()
    expect(native.stop).not.toHaveBeenCalled()
    unmount()
    expect(native.stop).toHaveBeenCalledTimes(1)
  })
})
