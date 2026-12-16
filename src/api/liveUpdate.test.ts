import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  shell: vi.fn<() => Promise<number | null>>(),
  staged: vi.fn<() => Promise<number | null>>(),
  stage: vi.fn(),
  enabled: vi.fn(() => true),
}))

vi.mock('../native/appInfo', () => ({ nativeAppBuild: m.shell }))
vi.mock('../native/liveUpdate', () => ({
  activeBundleVersion: () => 820,
  liveUpdatesEnabled: m.enabled,
  stageBundle: m.stage,
  stagedBundleVersion: m.staged,
}))
vi.mock('../lib/shareLink', () => ({ appUrl: () => 'https://foodly.example' }))

import { runLiveUpdate } from './liveUpdate'

const SHA = 'a'.repeat(64)
const versionJson = (minShellVersion: number) =>
  new Response(
    JSON.stringify({
      versionName: '2026.12.16-abc1234',
      versionCode: 830,
      bundleVersion: 830,
      bundleUrl: 'https://foodly.example/app/bundle-830.zip',
      bundleSha256: SHA,
      minShellVersion,
    }),
    { headers: { 'Content-Type': 'application/json' } },
  )

beforeEach(() => {
  m.shell.mockResolvedValue(812)
  m.staged.mockResolvedValue(null)
  m.stage.mockReset().mockResolvedValue('staged')
  m.enabled.mockReturnValue(true)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('runLiveUpdate', () => {
  it('stages a newer bundle for a shell that is new enough', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(versionJson(812))
    expect(await runLiveUpdate()).toBe('download')
    expect(m.stage).toHaveBeenCalledWith({
      version: 830,
      url: 'https://foodly.example/app/bundle-830.zip',
      sha256: SHA,
    })
  })

  it('leaves a bundle for a newer shell alone', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(versionJson(825))
    expect(await runLiveUpdate()).toBe('shell-too-old')
    expect(m.stage).not.toHaveBeenCalled()
  })

  it('does nothing offline, on errors and outside a release build', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValueOnce(false)
    expect(await runLiveUpdate()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()

    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockResolvedValue(
      new Response('<html></html>', { status: 403, headers: { 'Content-Type': 'text/html' } }),
    )
    expect(await runLiveUpdate()).toBeNull()

    m.enabled.mockReturnValue(false)
    expect(await runLiveUpdate()).toBeNull()
    expect(m.stage).not.toHaveBeenCalled()
  })
})
