import { APK_URL, AppNotReleasedError, fetchAppRelease } from './appRelease'

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' }, ...init })

afterEach(() => {
  vi.restoreAllMocks()
})

const RELEASE = {
  versionName: '2026.12.15-abc1234',
  versionCode: 812,
  shellVersion: 812,
  commit: 'abc1234def5678abc1234def5678abc1234def56',
  date: '2026-12-15T10:00:00Z',
  sha256: '00',
  size: 8_400_000,
}

describe('fetchAppRelease', () => {
  it('reads version and size from /app/version.json, uncached and without cookies', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(RELEASE))
    expect(await fetchAppRelease()).toEqual({ versionName: '2026.12.15-abc1234', size: 8_400_000 })
    expect(fetchMock).toHaveBeenCalledWith('/app/version.json', { cache: 'no-cache', credentials: 'omit' })
  })

  it('links the APK beside it', () => {
    expect(APK_URL).toBe('/app/foodly.apk')
  })

  it('reports a missing release for a 404 and for the SPA fallback page', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }))
    await expect(fetchAppRelease()).rejects.toBeInstanceOf(AppNotReleasedError)
    fetchMock.mockResolvedValueOnce(
      new Response('<!doctype html><html></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    )
    await expect(fetchAppRelease()).rejects.toBeInstanceOf(AppNotReleasedError)
  })

  it('rejects a server error and unexpected content as plain errors', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    fetchMock.mockResolvedValueOnce(json({}, { status: 503 }))
    await expect(fetchAppRelease()).rejects.toThrow('HTTP 503')
    fetchMock.mockResolvedValueOnce(new Response('not json', { headers: { 'Content-Type': 'application/json' } }))
    await expect(fetchAppRelease()).rejects.toThrow()
    fetchMock.mockResolvedValueOnce(json({ versionName: 'x', size: '8 MB' }))
    await expect(fetchAppRelease()).rejects.toThrow('unerwarteter Inhalt')
    fetchMock.mockResolvedValueOnce(json(null))
    await expect(fetchAppRelease()).rejects.toThrow('unerwarteter Inhalt')
  })
})
