import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../api'
import type { ShoppingList } from '../api/protocol'
import { SHOPPING_UNCHANGED } from '../api/shopping'
import { useListPolling } from './useListPolling'

const list = (version: number, id = 4) => ({ id, version }) as ShoppingList
const get = () => vi.mocked(foodly.shopping.get)
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

let visibility: DocumentVisibilityState
const setVisibility = (next: DocumentVisibilityState) => {
  visibility = next
  document.dispatchEvent(new Event('visibilitychange'))
}
const onNewer = vi.fn()
const onGone = vi.fn()
const start = (shown: ShoppingList | null = list(1)) =>
  renderHook(({ shown }) => useListPolling(shown, onNewer, onGone), { initialProps: { shown } })

beforeEach(() => {
  vi.useFakeTimers()
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  vi.spyOn(foodly.shopping, 'get').mockResolvedValue(SHOPPING_UNCHANGED as never)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  onNewer.mockReset()
  onGone.mockReset()
})

it('asks every 5 s with the shown version, and stops on leaving', async () => {
  const { rerender, unmount } = start()
  await pass(4_999)
  expect(get()).not.toHaveBeenCalled()
  await pass(1)
  expect(get()).toHaveBeenLastCalledWith(4, 1, expect.any(AbortSignal))
  expect(onNewer).not.toHaveBeenCalled()
  rerender({ shown: list(7) })
  get().mockResolvedValueOnce(list(8) as never)
  await pass(5_000)
  expect(get()).toHaveBeenLastCalledWith(4, 7, expect.any(AbortSignal))
  expect(onNewer).toHaveBeenCalledWith(list(8))
  unmount()
  await pass(60_000)
  expect(get()).toHaveBeenCalledTimes(2)
})

it('does not ask without a list, and switches to another one', async () => {
  const { rerender } = start(null)
  await pass(20_000)
  expect(get()).not.toHaveBeenCalled()
  rerender({ shown: list(3, 9) })
  await pass(5_000)
  expect(get()).toHaveBeenLastCalledWith(9, 3, expect.any(AbortSignal))
})

it('pauses while hidden and asks at once on return and on `online`', async () => {
  start()
  setVisibility('hidden')
  await pass(60_000)
  expect(get()).not.toHaveBeenCalled()
  setVisibility('visible')
  await pass(0)
  expect(get()).toHaveBeenCalledTimes(1)
  window.dispatchEvent(new Event('online'))
  await pass(0)
  expect(get()).toHaveBeenCalledTimes(2)
  await pass(5_000)
  expect(get()).toHaveBeenCalledTimes(3)
})

it('runs one request at a time; coming back drops a hanging one and asks at once', async () => {
  let answer: () => void = () => {}
  get().mockReturnValueOnce(new Promise((resolve) => (answer = () => resolve(list(2) as never))) as never)
  start()
  await pass(5_000)
  await pass(10_000)
  expect(get()).toHaveBeenCalledTimes(1)
  window.dispatchEvent(new Event('online'))
  await pass(0)
  expect(get()).toHaveBeenCalledTimes(2)
  expect(
    get()
      .mock.calls.map((c) => (c as unknown[])[2] as AbortSignal)
      .map((signal) => signal.aborted),
  ).toEqual([true, false])
  answer()
  await pass(4_999)
  expect(onNewer).not.toHaveBeenCalled()
  expect(get()).toHaveBeenCalledTimes(2)
})

it('ignores an answer after leaving, and does not go on', async () => {
  let answer: () => void = () => {}
  get().mockReturnValueOnce(new Promise((resolve) => (answer = () => resolve(list(2) as never))) as never)
  const { unmount } = start()
  await pass(5_000)
  unmount()
  answer()
  await pass(60_000)
  expect(get()).toHaveBeenCalledTimes(1)
  expect(onNewer).not.toHaveBeenCalled()
})

it('goes on after a request that never settles', async () => {
  get().mockReturnValueOnce(new Promise(() => {}) as never)
  start()
  await pass(5_000)
  await pass(25_000)
  expect(get()).toHaveBeenCalledTimes(2)
})

it('widens the gap with each failure, and returns to 5 s after a success', async () => {
  get().mockRejectedValue(new Error('kaputt'))
  start()
  const calls = async (ms: number) => {
    await pass(ms)
    return get().mock.calls.length
  }
  expect(await calls(5_000)).toBe(1)
  expect(await calls(5_000)).toBe(2)
  expect(await calls(9_999)).toBe(2)
  expect(await calls(1)).toBe(3)
  expect(await calls(19_999)).toBe(3)
  get().mockResolvedValue(SHOPPING_UNCHANGED as never)
  expect(await calls(1)).toBe(4)
  expect(await calls(5_000)).toBe(5)
})

it('stops at a 404 and reports the list as gone', async () => {
  get().mockRejectedValue(new ApiError('Not found', 404))
  start()
  await pass(60_000)
  expect(get()).toHaveBeenCalledTimes(1)
  expect(onGone).toHaveBeenCalledWith(4)
})
