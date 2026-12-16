import {
  APK_URL,
  AppNotReleasedError,
  checkAppUpdate,
  decideLiveUpdate,
  fetchAppRelease,
  fetchLatestApp,
  parseLiveBundle,
  releaseUrls,
} from './appRelease'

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

describe('app update (#562)', () => {
  const URLS = {
    versionUrl: 'https://foodly.example/app/version.json',
    apkUrl: 'https://foodly.example/app/foodly.apk',
  }
  const onLine = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value)

  it('builds the release URLs from an https web address only', () => {
    expect(releaseUrls('https://foodly.example')).toEqual(URLS)
    expect(releaseUrls('http://foodly.example')).toBeNull()
    expect(releaseUrls(null)).toBeNull()
  })

  it('reads version.json from the absolute URL, never cached, without cookies', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(RELEASE))
    expect(await fetchLatestApp(URLS.versionUrl)).toEqual(RELEASE)
    expect(fetchMock).toHaveBeenCalledWith(
      URLS.versionUrl,
      expect.objectContaining({ cache: 'no-store', credentials: 'omit' }),
    )
  })

  it('fails on a Cloudflare challenge and on the SPA page', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<html>challenge</html>', { status: 403, headers: { 'Content-Type': 'text/html' } }),
    )
    await expect(fetchLatestApp(URLS.versionUrl)).rejects.toThrow('HTTP 403')
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
    )
    await expect(fetchLatestApp(URLS.versionUrl)).rejects.toBeInstanceOf(AppNotReleasedError)
  })

  it('offers a newer versionCode with its versionName and the APK URL', async () => {
    expect(await checkAppUpdate(811, URLS, async () => RELEASE)).toEqual({
      status: 'available',
      versionName: '2026.12.15-abc1234',
      apkUrl: URLS.apkUrl,
    })
  })

  it('is current for the same or an older versionCode', async () => {
    expect(await checkAppUpdate(812, URLS, async () => RELEASE)).toEqual({ status: 'current' })
    expect(await checkAppUpdate(900, URLS, async () => RELEASE)).toEqual({ status: 'current' })
  })

  it('offers the APK only when the bundle needs a newer shell, once version.json names one (#563)', async () => {
    const live = { ...RELEASE, versionCode: 830, minShellVersion: 812 }
    expect(await checkAppUpdate(812, URLS, async () => live)).toEqual({ status: 'current' })
    expect(await checkAppUpdate(811, URLS, async () => live)).toMatchObject({ status: 'available' })
  })

  it('rejects broken version.json', async () => {
    for (const data of [
      null,
      'x',
      { versionName: 'a' },
      { versionName: '', versionCode: 3 },
      { ...RELEASE, versionCode: '812' },
      { ...RELEASE, versionCode: 1.5 },
    ]) {
      await expect(checkAppUpdate(1, URLS, async () => data)).rejects.toThrow('unerwarteter Inhalt')
    }
    await expect(checkAppUpdate(1, URLS, () => Promise.reject(new SyntaxError('Unexpected token')))).rejects.toThrow(
      SyntaxError,
    )
  })

  it('reports offline without asking the server, and when the request fails offline', async () => {
    onLine(false)
    const load = vi.fn(async () => RELEASE)
    expect(await checkAppUpdate(1, URLS, load)).toEqual({ status: 'offline' })
    expect(load).not.toHaveBeenCalled()

    const online = onLine(true)
    expect(
      await checkAppUpdate(1, URLS, () => {
        online.mockReturnValue(false)
        return Promise.reject(new TypeError('Failed to fetch'))
      }),
    ).toEqual({ status: 'offline' })
  })

  it('counts a server without an APK as current', async () => {
    expect(await checkAppUpdate(1, URLS, () => Promise.reject(new AppNotReleasedError()))).toEqual({
      status: 'current',
    })
  })

  it('keeps a failed request while online an error', async () => {
    onLine(true)
    await expect(checkAppUpdate(1, URLS, () => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow(
      'Failed to fetch',
    )
  })
})

describe('live update decision (#563)', () => {
  const SHA = 'a'.repeat(64)
  const LIVE = {
    ...RELEASE,
    versionCode: 830,
    bundleVersion: 830,
    bundleUrl: 'https://foodly.example/app/bundle-830.zip',
    bundleSha256: SHA,
    minShellVersion: 812,
  }
  const bundle = parseLiveBundle(LIVE)

  it('reads the bundle fields from version.json', () => {
    expect(bundle).toEqual({ bundleVersion: 830, url: LIVE.bundleUrl, sha256: SHA, minShellVersion: 812 })
  })

  it('has no bundle in an older version.json or one it cannot trust', () => {
    expect(parseLiveBundle(RELEASE)).toBeNull()
    expect(parseLiveBundle(null)).toBeNull()
    expect(parseLiveBundle({ ...LIVE, bundleUrl: 'http://foodly.example/app/bundle-830.zip' })).toBeNull()
    expect(parseLiveBundle({ ...LIVE, bundleSha256: 'A'.repeat(64) })).toBeNull()
    expect(parseLiveBundle({ ...LIVE, bundleSha256: '00' })).toBeNull()
    expect(parseLiveBundle({ ...LIVE, minShellVersion: undefined })).toBeNull()
    expect(parseLiveBundle({ ...LIVE, bundleVersion: '830' })).toBeNull()
  })

  it('downloads a newer bundle when the shell is new enough', () => {
    expect(decideLiveUpdate(bundle, { shell: 812, active: 820, staged: null })).toEqual({ action: 'download', bundle })
    expect(decideLiveUpdate(bundle, { shell: 830, active: 812, staged: 820 })).toEqual({ action: 'download', bundle })
  })

  it('leaves a bundle that needs a newer shell to the APK update', () => {
    expect(decideLiveUpdate(bundle, { shell: 811, active: 811, staged: null })).toEqual({ action: 'shell-too-old' })
  })

  it('does nothing for the same or an older version', () => {
    expect(decideLiveUpdate(bundle, { shell: 812, active: 830, staged: null })).toEqual({ action: 'none' })
    expect(decideLiveUpdate(bundle, { shell: 840, active: 840, staged: null })).toEqual({ action: 'none' })
    expect(decideLiveUpdate(null, { shell: 812, active: 812, staged: null })).toEqual({ action: 'none' })
  })

  it('never downloads a version again that is queued, was rolled back or had the wrong sha256', () => {
    expect(decideLiveUpdate(bundle, { shell: 812, active: 820, staged: 830 })).toEqual({ action: 'none' })
  })
})
