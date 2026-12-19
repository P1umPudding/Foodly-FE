import { act, render, screen } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router'

const m = vi.hoisted(() => ({ autoCheck: vi.fn(), toast: vi.fn() }))
vi.mock('../../hooks/useAppUpdate', async (actual) => ({
  ...(await actual<typeof import('../../hooks/useAppUpdate')>()),
  autoCheckAppUpdate: m.autoCheck,
}))
vi.mock('@postxl/ui-components', () => ({ toast: m.toast }))

import { AppUpdateToast } from './AppUpdateToast'

beforeEach(() => {
  m.autoCheck.mockReset()
  m.toast.mockReset()
})

function renderAt() {
  render(
    <MemoryRouter initialEntries={['/']} useTransitions={false}>
      <AppUpdateToast />
      <Link to="/profile">Zum Profil</Link>
      <Routes>
        <Route path="/" element={null} />
        <Route path="/profile" element={<p>Profil</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AppUpdateToast', () => {
  it('announces a new app version with a way to the profile', async () => {
    m.autoCheck.mockResolvedValue({
      status: 'available',
      versionName: 'x',
      apkUrl: 'https://x/app/foodly.apk',
      installedVersionName: null,
    })
    renderAt()
    await vi.waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1))
    const [title, options] = m.toast.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }]
    expect(title).toBe('Neue App-Version verfügbar')
    expect(options.action.label).toBe('Ansehen')
    options.action.onClick()
    await screen.findByText('Profil')
  })

  it('checks once, also when the route changes while the check runs', async () => {
    let resolve!: (value: unknown) => void
    m.autoCheck.mockReturnValue(new Promise((r) => (resolve = r)))
    renderAt()
    const link = screen.getByRole('link', { name: 'Zum Profil' })
    act(() => link.click())
    await screen.findByText('Profil')
    expect(m.autoCheck).toHaveBeenCalledTimes(1)
    resolve({ status: 'available', versionName: 'x', apkUrl: 'https://x/app/foodly.apk', installedVersionName: null })
    await vi.waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1))
  })

  it('stays quiet when the app is current or the check was skipped', async () => {
    m.autoCheck.mockResolvedValueOnce({ status: 'current', versionName: '0.7.0' })
    renderAt()
    await vi.waitFor(() => expect(m.autoCheck).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(m.toast).not.toHaveBeenCalled()
  })

  it('announces a new web bundle, too (#794)', async () => {
    m.autoCheck.mockResolvedValue({ status: 'live-ready', versionName: '0.7.0', bundleVersion: 414 })
    renderAt()
    await vi.waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1))
    expect(m.toast.mock.calls[0][0]).toBe('Neue App-Version verfügbar')
  })
})
