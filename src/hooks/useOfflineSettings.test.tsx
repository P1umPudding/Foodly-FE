import { StrictMode } from 'react'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_OFFLINE_SETTINGS, saveOfflineSettings, type OfflineSettings } from '../api/offline'
import { useOfflineSettings } from './useOfflineSettings'
import { useOfflineEnabled } from './useOffline'

const KEY = 'foodly.offline.settings'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('useOfflineSettings', () => {
  it('keeps both of two updates in one batch, saves each once and never notifies during render', () => {
    const consoleError = vi.spyOn(console, 'error')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    let current: readonly [OfflineSettings, (patch: Partial<OfflineSettings>) => void] | undefined
    let enabled: boolean | undefined
    // A separate component that also subscribes to the settings (via the offline status), as in the app shell: a
    // notify from inside a state updater would update it while the settings component renders.
    function Settings() {
      current = useOfflineSettings()
      return null
    }
    function Enabled() {
      enabled = useOfflineEnabled()
      return null
    }
    render(
      <StrictMode>
        <Settings />
        <Enabled />
      </StrictMode>,
    )
    act(() => {
      const [, update] = current!
      // The first update is computed eagerly, the second while rendering: that one has to change what Enabled shows.
      update({ images: 'always' })
      update({ enabled: true })
    })
    expect(current![0]).toMatchObject({ enabled: true, images: 'always' })
    expect(enabled).toBe(true)
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ enabled: true, images: 'always' })
    expect(setItem.mock.calls.filter(([key]) => key === KEY)).toHaveLength(2)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('returns the same object until the settings change', () => {
    const { result, rerender } = renderHook(() => useOfflineSettings())
    const first = result.current[0]
    rerender()
    expect(result.current[0]).toBe(first)
    act(() => result.current[1]({ download: 'mobile' }))
    expect(result.current[0]).not.toBe(first)
    expect(result.current[0].download).toBe('mobile')
  })

  it('shares changes between instances', () => {
    const a = renderHook(() => useOfflineSettings())
    const b = renderHook(() => useOfflineSettings())
    act(() => a.result.current[1]({ upload: 'mobile' }))
    expect(b.result.current[0].upload).toBe('mobile')
  })

  it('keeps the choice for this visit when storage refuses the write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    const { result } = renderHook(() => useOfflineSettings())
    act(() => result.current[1]({ enabled: true }))
    expect(result.current[0].enabled).toBe(true)
    // A successful save drops the in-memory fallback, so later tests start from storage again.
    vi.restoreAllMocks()
    act(() => saveOfflineSettings(DEFAULT_OFFLINE_SETTINGS))
  })
})
