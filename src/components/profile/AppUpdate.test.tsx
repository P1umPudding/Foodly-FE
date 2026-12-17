import { fireEvent, render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({ platform: 'android' as 'web' | 'android', openExternal: vi.fn() }))
vi.mock('../../native/platform', () => ({ isNative: () => m.platform !== 'web', platform: () => m.platform }))
vi.mock('../../native/openExternal', () => ({ openExternal: m.openExternal }))

import { foodly } from '../../api'
import { resetAppUpdateForTests } from '../../hooks/useAppUpdate'
import { AppUpdate } from './AppUpdate'

beforeEach(() => {
  vi.stubEnv('VITE_APP_URL', 'https://foodly.example')
  m.platform = 'android'
  m.openExternal.mockReset()
  resetAppUpdateForTests()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const search = () => fireEvent.click(screen.getByRole('button', { name: 'Nach Updates suchen' }))

describe('AppUpdate', () => {
  it('is not shown in the browser', () => {
    m.platform = 'web'
    const { container } = render(<AppUpdate />)
    expect(container.innerHTML).toBe('')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('says Foodly is up to date', async () => {
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue({ status: 'current' })
    render(<AppUpdate />)
    screen.getByRole('heading', { name: 'App-Update' })
    search()
    await screen.findByText('Foodly ist aktuell.')
    screen.getByRole('button', { name: 'Nach Updates suchen' })
  })

  it('offers the update and opens the APK in the external browser', async () => {
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue({
      status: 'available',
      versionName: '2026.12.16-def5678',
      apkUrl: 'https://foodly.example/app/foodly.apk',
      installedVersionName: '2026.12.14-0000001',
    })
    render(<AppUpdate />)
    search()
    fireEvent.click(await screen.findByRole('button', { name: 'Update auf 2026.12.16-def5678' }))
    expect(m.openExternal).toHaveBeenCalledWith('https://foodly.example/app/foodly.apk')
    screen.getByText('Die Datei wird im Browser geladen. Danach öffnen und installieren.')
  })

  it('names installed and new release version (#736)', async () => {
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue({
      status: 'available',
      versionName: '0.6.0',
      apkUrl: 'https://foodly.example/app/foodly.apk',
      installedVersionName: '0.5.0',
    })
    render(<AppUpdate />)
    search()
    await screen.findByRole('button', { name: 'Update: 0.5.0 → 0.6.0' })
  })

  it('shows a hint offline and on failure, no dialog', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(foodly, 'appUpdate')
      .mockResolvedValueOnce({ status: 'offline' })
      .mockRejectedValueOnce(new Error('HTTP 403'))
    render(<AppUpdate />)
    search()
    await screen.findByText('Offline. Zum Suchen braucht Foodly eine Verbindung.')
    search()
    await screen.findByText('Prüfung gerade nicht möglich. Später noch einmal versuchen.')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
