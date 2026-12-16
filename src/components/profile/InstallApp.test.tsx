import { act, fireEvent, render, screen } from '@testing-library/react'
import { foodly } from '../../api'
import { AppNotReleasedError } from '../../api/appRelease'
import { captureInstallPrompt } from '../../hooks/useInstallTarget'
import { InstallApp } from './InstallApp'

const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'

const useUserAgent = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)

function firePrompt() {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(() => Promise.resolve({ outcome: 'accepted' })),
  })
  act(() => void window.dispatchEvent(event))
  return event
}

let stopCapture: () => void

beforeEach(() => {
  stopCapture = captureInstallPrompt()
})

afterEach(() => {
  stopCapture()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('InstallApp', () => {
  it('links the APK in an Android browser, with its size from version.json', async () => {
    useUserAgent(ANDROID)
    const release = vi
      .spyOn(foodly, 'appRelease')
      .mockResolvedValue({ versionName: '2026.12.15-abc1234', size: 8_400_000 })
    render(<InstallApp />)
    screen.getByRole('heading', { name: 'App installieren' })
    screen.getByText('Foodly gibt es als App, die auch offline funktioniert.')
    await screen.findByText('8,4 MB')
    const link = screen.getByRole('link', { name: 'App herunterladen' })
    expect(link.getAttribute('href')).toBe('/app/foodly.apk')
    screen.getByText(/Android fragt einmal, ob der Browser Apps installieren darf: erlauben\./)
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('keeps the APK link but drops the size when version.json fails', async () => {
    useUserAgent(ANDROID)
    vi.spyOn(foodly, 'appRelease').mockRejectedValue(new Error('offline'))
    render(<InstallApp />)
    await act(() => new Promise((r) => setTimeout(r, 0)))
    expect(screen.getByRole('link', { name: 'App herunterladen' }).getAttribute('href')).toBe('/app/foodly.apk')
    expect(screen.queryByText(/MB/)).toBeNull()
  })

  it('hides the section on Android when the server has no APK', async () => {
    useUserAgent(ANDROID)
    vi.spyOn(foodly, 'appRelease').mockRejectedValue(new AppNotReleasedError())
    render(<InstallApp />)
    await act(() => new Promise((r) => setTimeout(r, 0)))
    expect(screen.queryByRole('heading', { name: 'App installieren' })).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('logs a failing prompt instead of leaving it unhandled', async () => {
    const event = firePrompt()
    event.prompt.mockRejectedValueOnce(new DOMException('no gesture', 'NotAllowedError'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<InstallApp />)
    fireEvent.click(screen.getByRole('button', { name: 'Als App installieren' }))
    await act(() => new Promise((r) => setTimeout(r, 0)))
    expect(log).toHaveBeenCalledTimes(1)
  })

  it('calls the remembered prompt on a desktop, once', async () => {
    const event = firePrompt()
    expect(event.defaultPrevented).toBe(true)
    const release = vi.spyOn(foodly, 'appRelease')
    render(<InstallApp />)
    fireEvent.click(screen.getByRole('button', { name: 'Als App installieren' }))
    expect(event.prompt).toHaveBeenCalledTimes(1)
    // A used prompt can't be shown again: the section goes until the browser fires a new one.
    await act(() => Promise.resolve())
    expect(screen.queryByRole('heading', { name: 'App installieren' })).toBeNull()
    expect(release).not.toHaveBeenCalled()
  })

  it('appears when the prompt arrives after the profile mounted, and goes once the app is installed', () => {
    render(<InstallApp />)
    expect(screen.queryByRole('heading', { name: 'App installieren' })).toBeNull()
    firePrompt()
    screen.getByRole('button', { name: 'Als App installieren' })
    act(() => void window.dispatchEvent(new Event('appinstalled')))
    expect(screen.queryByRole('button', { name: 'Als App installieren' })).toBeNull()
  })

  it('shows the home-screen hint on iOS instead of the APK', () => {
    useUserAgent(IPHONE)
    render(<InstallApp />)
    screen.getByText('Auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('is hidden in the native app and in an installed PWA', () => {
    useUserAgent(ANDROID)
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
    const { unmount } = render(<InstallApp />)
    expect(screen.queryByRole('heading', { name: 'App installieren' })).toBeNull()
    unmount()
    vi.unstubAllGlobals()
    const matchMedia = window.matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
      query === '(display-mode: standalone)'
        ? ({ ...matchMedia(query), matches: true } as MediaQueryList)
        : matchMedia(query),
    )
    const { unmount: unmountPwa } = render(<InstallApp />)
    expect(screen.queryByRole('heading', { name: 'App installieren' })).toBeNull()
    unmountPwa()
  })

  it('is hidden in a home-screen app on iOS (navigator.standalone)', () => {
    useUserAgent(IPHONE)
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    try {
      render(<InstallApp />)
      expect(screen.queryByRole('heading', { name: 'App installieren' })).toBeNull()
    } finally {
      delete (navigator as Navigator & { standalone?: boolean }).standalone
    }
  })
})
