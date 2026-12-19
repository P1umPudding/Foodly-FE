import { act, fireEvent, render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({
  platform: 'android' as 'web' | 'android',
  openExternal: vi.fn(),
  restart: vi.fn(),
  download: vi.fn(),
}))
vi.mock('../../native/platform', () => ({ isNative: () => m.platform !== 'web', platform: () => m.platform }))
vi.mock('../../native/openExternal', () => ({ openExternal: m.openExternal }))
vi.mock('../../native/liveUpdate', () => ({ restartWithStagedBundle: m.restart }))
vi.mock('../../api/liveUpdate', () => ({ downloadLiveBundle: m.download, atStartDownload: () => null }))

import { foodly } from '../../api'
import { resetAppUpdateForTests } from '../../hooks/useAppUpdate'
import { AppUpdate } from './AppUpdate'

beforeEach(() => {
  vi.stubEnv('VITE_APP_URL', 'https://foodly.example')
  m.platform = 'android'
  m.openExternal.mockReset()
  m.restart.mockReset()
  m.download.mockReset()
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
    vi.spyOn(foodly, 'appUpdate')
      .mockResolvedValueOnce({ status: 'current', versionName: '0.7.0' })
      .mockResolvedValueOnce({ status: 'current', versionName: null })
    render(<AppUpdate />)
    screen.getByRole('heading', { name: 'App-Update' })
    search()
    await screen.findByText('Foodly ist aktuell (Version 0.7.0).')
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

  const LIVE_DOWNLOAD = {
    status: 'live-download',
    versionName: '0.7.0',
    bundle: { bundleVersion: 414, url: 'https://foodly.example/app/bundle-414.zip', sha256: 'a', minShellVersion: 333 },
    apkUrl: 'https://foodly.example/app/foodly.apk',
  } as const

  it('loads a new web bundle, then restarts into it (#794)', async () => {
    let finish: (result: string) => void = () => {}
    m.download.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    m.restart.mockReturnValue(new Promise(() => {}))
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue(LIVE_DOWNLOAD)
    render(<AppUpdate />)
    search()
    await screen.findByText('Neue Version 0.7.0 wird geladen …')
    expect(screen.getByRole('button', { name: 'Nach Updates suchen' })).toHaveProperty('disabled', true)
    await act(async () => finish('staged'))
    screen.getByText('Version 0.7.0 ist bereit.')
    fireEvent.click(screen.getByRole('button', { name: 'Jetzt neu starten' }))
    expect(m.restart).toHaveBeenCalledWith(414, expect.any(Function))
    expect(screen.getByRole('button', { name: 'Jetzt neu starten' })).toHaveProperty('disabled', true)
  })

  it('says so when the restart fails', async () => {
    m.restart.mockResolvedValue('failed')
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue({ status: 'live-ready', versionName: '0.7.0', bundleVersion: 414 })
    render(<AppUpdate />)
    search()
    fireEvent.click(await screen.findByRole('button', { name: 'Jetzt neu starten' }))
    await screen.findByText('Neustart nicht möglich. Später noch einmal versuchen.')
  })

  it('checks again when the queued bundle is gone', async () => {
    m.restart.mockResolvedValue('nothing')
    m.download.mockResolvedValue('given-up')
    vi.spyOn(foodly, 'appUpdate')
      .mockResolvedValueOnce({ status: 'live-ready', versionName: '0.7.0', bundleVersion: 414 })
      .mockResolvedValueOnce(LIVE_DOWNLOAD)
    render(<AppUpdate />)
    search()
    fireEvent.click(await screen.findByRole('button', { name: 'Jetzt neu starten' }))
    await screen.findByRole('button', { name: 'APK herunterladen' })
    expect(foodly.appUpdate).toHaveBeenCalledTimes(2)
  })

  it('reports a failed download, with the APK as way out once given up (#794)', async () => {
    vi.spyOn(foodly, 'appUpdate').mockResolvedValue(LIVE_DOWNLOAD)
    m.download.mockResolvedValueOnce('failed').mockResolvedValueOnce('given-up')
    render(<AppUpdate />)
    search()
    await screen.findByText('Update konnte nicht geladen werden. Später noch einmal versuchen.')
    expect(screen.queryByRole('button', { name: 'APK herunterladen' })).toBeNull()
    search()
    fireEvent.click(await screen.findByRole('button', { name: 'APK herunterladen' }))
    expect(m.openExternal).toHaveBeenCalledWith('https://foodly.example/app/foodly.apk')
  })
})
