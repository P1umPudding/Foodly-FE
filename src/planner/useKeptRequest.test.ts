import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useKeptRequest } from './useKeptRequest'

const setup = (load: (key: string) => Promise<string>) =>
  renderHook(({ k }) => useKeptRequest(k, () => load(k)), { initialProps: { k: 'a' } })

it('keeps the data while it loads again, and when that fails', async () => {
  const load = vi
    .fn()
    .mockResolvedValueOnce('eins')
    .mockResolvedValueOnce('zwei')
    .mockRejectedValueOnce(new Error('weg'))
  const { result } = setup(load)
  expect(result.current.status).toBe('loading')
  await waitFor(() => expect(result.current.data).toBe('eins'))
  act(() => result.current.reload())
  expect(result.current).toMatchObject({ status: 'ready', data: 'eins' })
  await waitFor(() => expect(result.current.data).toBe('zwei'))
  await act(async () => result.current.reload())
  expect(load).toHaveBeenCalledTimes(3)
  expect(result.current).toMatchObject({ status: 'ready', data: 'zwei', error: null })
})

it('never shows one key’s data for another, and loads again after an error', async () => {
  const load = vi
    .fn()
    .mockResolvedValueOnce('eins')
    .mockRejectedValueOnce(new Error('weg'))
    .mockResolvedValueOnce('zwei')
  const { result, rerender } = setup(load)
  await waitFor(() => expect(result.current.data).toBe('eins'))
  rerender({ k: 'b' })
  expect(result.current).toMatchObject({ status: 'loading', data: null })
  await waitFor(() => expect(result.current.error?.message).toBe('weg'))
  act(() => result.current.reload())
  expect(result.current.status).toBe('loading')
  await waitFor(() => expect(result.current.data).toBe('zwei'))
})

it('shows a change at once, and a load from before it doesn’t bring the old data back', async () => {
  let late = (_: string) => {}
  const load = vi
    .fn()
    .mockResolvedValueOnce('eins')
    .mockImplementationOnce(() => new Promise<string>((resolve) => (late = resolve)))
    .mockResolvedValueOnce('drei')
  const { result } = setup(load)
  await waitFor(() => expect(result.current.data).toBe('eins'))
  act(() => result.current.reload())
  act(() => result.current.change((s) => `${s}!`))
  expect(result.current.data).toBe('eins!')
  await act(async () => late('eins'))
  expect(result.current.data).toBe('eins!')
  act(() => result.current.reload())
  await waitFor(() => expect(result.current.data).toBe('drei'))
})
