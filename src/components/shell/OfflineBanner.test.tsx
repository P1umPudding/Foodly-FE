import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveOfflineSettings, DEFAULT_OFFLINE_SETTINGS } from '../../api/offline'
import { OfflineBanner } from './OfflineBanner'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('OfflineBanner', () => {
  it('shows while offline mode is on and the network is gone', () => {
    let online = true
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
    saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true })
    render(<OfflineBanner />)
    expect(screen.queryByRole('status')).toBeNull()

    online = false
    act(() => void window.dispatchEvent(new Event('offline')))
    expect(screen.getByRole('status').textContent).toBe('Offline – zeigt gespeicherte Rezepte')

    act(() => saveOfflineSettings(DEFAULT_OFFLINE_SETTINGS))
    expect(screen.queryByRole('status')).toBeNull()
  })
})
