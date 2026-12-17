import { render, screen } from '@testing-library/react'
import { foodly } from '../../api'
import { AppVersion, versionLines } from './AppVersion'

const m = vi.hoisted(() => ({ getInfo: vi.fn() }))
vi.mock('@capacitor/app', () => ({ App: { getInfo: m.getInfo } }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const BUILD = '2026.12.17-de461f2'

describe('versionLines', () => {
  it('shows the release version, the build below it', () => {
    expect(versionLines({ release: '0.5.0', build: BUILD, shell: null, server: null })).toEqual({
      main: 'Version 0.5.0',
      details: ['Build 2026.12.17 · de461f2'],
    })
  })

  it('adds the app shell only when its versionName differs', () => {
    expect(versionLines({ release: '0.5.0', build: BUILD, shell: '0.5.0', server: null }).details).toEqual([
      'Build 2026.12.17 · de461f2',
    ])
    expect(versionLines({ release: '0.6.0', build: BUILD, shell: '0.5.0', server: null }).details).toEqual([
      'Build 2026.12.17 · de461f2',
      'App-Hülle 0.5.0',
    ])
  })

  it('adds the server version when there is one', () => {
    expect(versionLines({ release: '0.5.0', build: BUILD, shell: null, server: '0.4.0' }).details).toEqual([
      'Build 2026.12.17 · de461f2',
      'Server 0.4.0',
    ])
  })

  it('falls back to the build without a release version', () => {
    for (const release of ['', '0.0.0']) {
      expect(versionLines({ release, build: BUILD, shell: null, server: null })).toEqual({
        main: `Version ${BUILD}`,
        details: [],
      })
      expect(versionLines({ release, build: BUILD, shell: '2026.12.14-0000001', server: null }).main).toBe(
        `App 2026.12.14-0000001 · Web ${BUILD}`,
      )
    }
  })
})

describe('AppVersion', () => {
  it('shows the release version large and the build small below it in the browser', () => {
    render(<AppVersion />)
    expect(screen.getByText(`Version ${__FOODLY_RELEASE__}`).className).toContain('text-sm')
    expect(screen.getByText(`Build ${__FOODLY_VERSION__.replace('-', ' · ')}`).className).toContain('text-xs')
    expect(m.getInfo).not.toHaveBeenCalled()
  })

  it('shows the app shell when it differs', async () => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
    m.getInfo.mockResolvedValue({ version: '0.4.0' })
    render(<AppVersion />)
    await screen.findByText('App-Hülle 0.4.0')
  })

  it('shows the server version from /health', async () => {
    vi.spyOn(foodly, 'serverVersion').mockResolvedValue('0.4.0')
    render(<AppVersion />)
    await screen.findByText('Server 0.4.0')
  })

  // The app shell's line shows once the shell answered; by then the server request has long settled.
  it.each([
    ['has no version', () => Promise.resolve(null)],
    ['fails', () => Promise.reject(new Error('offline'))],
  ])('leaves the server line out when the server %s', async (_, answer) => {
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
    m.getInfo.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ version: '0.4.0' }), 20)))
    vi.spyOn(foodly, 'serverVersion').mockImplementation(answer)
    render(<AppVersion />)
    await screen.findByText('App-Hülle 0.4.0')
    expect(screen.queryByText(/^Server /)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
