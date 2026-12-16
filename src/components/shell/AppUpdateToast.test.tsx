import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'

const m = vi.hoisted(() => ({ autoCheck: vi.fn(), toast: vi.fn() }))
vi.mock('../../hooks/useAppUpdate', () => ({ autoCheckAppUpdate: m.autoCheck }))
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
      <Routes>
        <Route path="/" element={null} />
        <Route path="/profile" element={<p>Profil</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AppUpdateToast', () => {
  it('announces a new app version with a way to the profile', async () => {
    m.autoCheck.mockResolvedValue({ status: 'available', versionName: 'x', apkUrl: 'https://x/app/foodly.apk' })
    renderAt()
    await vi.waitFor(() => expect(m.toast).toHaveBeenCalledTimes(1))
    const [title, options] = m.toast.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }]
    expect(title).toBe('Neue App-Version verfügbar')
    expect(options.action.label).toBe('Ansehen')
    options.action.onClick()
    await screen.findByText('Profil')
  })

  it('stays quiet when the app is current or the check was skipped', async () => {
    m.autoCheck.mockResolvedValueOnce({ status: 'current' })
    renderAt()
    await vi.waitFor(() => expect(m.autoCheck).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(m.toast).not.toHaveBeenCalled()
  })
})
