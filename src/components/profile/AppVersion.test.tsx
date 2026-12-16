import { render, screen } from '@testing-library/react'
import { AppVersion } from './AppVersion'

const m = vi.hoisted(() => ({ getInfo: vi.fn() }))
vi.mock('@capacitor/app', () => ({ App: { getInfo: m.getInfo } }))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AppVersion', () => {
  it('shows the build version in the browser', () => {
    render(<AppVersion />)
    expect(screen.getByText(`Version ${__FOODLY_VERSION__}`).className).toContain('text-muted-foreground')
    expect(m.getInfo).not.toHaveBeenCalled()
  })

  it('shows the app and the web version in the app', async () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
    m.getInfo.mockResolvedValue({ version: '2026.12.14-0000001' })
    render(<AppVersion />)
    await screen.findByText(`App 2026.12.14-0000001 · Web ${__FOODLY_VERSION__}`)
  })
})
