// Separate from OfflineSettings.test.tsx: the usage read is replaced through a module mock, which would apply to
// every test in that file.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OfflineDbBlockedError } from '../../api/offline/db'
import { OfflineSettings } from './OfflineSettings'

vi.mock('../../api/offline/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/offline/db')>()),
  isOfflineStoreAvailable: () => true,
  offlineUsageBytes: () => Promise.reject(new OfflineDbBlockedError()),
}))

afterEach(cleanup)

describe('OfflineSettings with the store blocked by another tab', () => {
  it('says so in the usage row', async () => {
    render(<OfflineSettings />)
    await waitFor(() =>
      expect(screen.getByTestId('offline-usage').textContent).toBe('In einem anderen Tab ist Foodly noch offen'),
    )
  })
})
