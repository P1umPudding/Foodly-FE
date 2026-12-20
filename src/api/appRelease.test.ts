import {
  parseServerVersion,
  updateLabel,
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

const app = (build: number) => ({ build, versionName: null })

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

  it('offers a newer versionCode with its versionName, the installed versionName and the APK URL', async () => {
    expect(await checkAppUpdate({ build: 811, versionName: '0.5.0' }, URLS, async () => RELEASE)).toEqual({
      status: 'available',
      versionName: '2026.12.15-abc1234',
      apkUrl: URLS.apkUrl,
      installedVersionName: '0.5.0',
    })
  })

  it('is current for the same or an older versionCode', async () => {
    const current = { status: 'current', versionName: null }
    expect(await checkAppUpdate(app(812), URLS, async () => RELEASE)).toEqual(current)
    expect(await checkAppUpdate(app(900), URLS, async () => RELEASE)).toEqual(current)
  })

  it('offers the APK only when the bundle needs a newer shell, once version.json names one (#563)', async () => {
    const live = { ...RELEASE, versionCode: 830, minShellVersion: 812 }
    expect(await checkAppUpdate(app(812), URLS, async () => live)).toEqual({ status: 'current', versionName: null })
    expect(await checkAppUpdate(app(811), URLS, async () => live)).toMatchObject({ status: 'available' })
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
      await expect(checkAppUpdate(app(1), URLS, async () => data)).rejects.toThrow('unerwarteter Inhalt')
    }
    await expect(
      checkAppUpdate(app(1), URLS, () => Promise.reject(new SyntaxError('Unexpected token'))),
    ).rejects.toThrow(SyntaxError)
  })

  it('reports offline without asking the server, and when the request fails offline', async () => {
    onLine(false)
    const load = vi.fn(async () => RELEASE)
    expect(await checkAppUpdate(app(1), URLS, load)).toEqual({ status: 'offline' })
    expect(load).not.toHaveBeenCalled()

    const online = onLine(true)
    expect(
      await checkAppUpdate(app(1), URLS, () => {
        online.mockReturnValue(false)
        return Promise.reject(new TypeError('Failed to fetch'))
      }),
    ).toEqual({ status: 'offline' })
  })

  it('counts a server without an APK as current', async () => {
    expect(await checkAppUpdate(app(1), URLS, () => Promise.reject(new AppNotReleasedError()))).toEqual({
      status: 'current',
      versionName: null,
    })
  })

  it('keeps a failed request while online an error', async () => {
    onLine(true)
    await expect(checkAppUpdate(app(1), URLS, () => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow(
      'Failed to fetch',
    )
  })
})

describe('app update with live updates (#794)', () => {
  const URLS = {
    versionUrl: 'https://foodly.example/app/version.json',
    apkUrl: 'https://foodly.example/app/foodly.apk',
  }
  // The server's state of 19.12.: 0.7.0, bundle 414, shell 333.
  const LATEST = {
    versionName: '0.7.0',
    versionCode: 414,
    bundleVersion: 414,
    bundleUrl: 'https://foodly.example/app/bundle-414.zip',
    bundleSha256: 'a'.repeat(64),
    minShellVersion: 333,
  }
  const installed = { build: 340, versionName: '0.6.0', runningVersion: '0.6.2' }
  const check = (live: { active: number; staged: number | null; next: number | null } | undefined, data = LATEST) =>
    checkAppUpdate(installed, URLS, async () => data, live)

  it('downloads a newer bundle that is neither queued nor tried (AC1)', async () => {
    expect(await check({ active: 400, staged: null, next: null })).toEqual({
      status: 'live-download',
      versionName: '0.7.0',
      bundle: { bundleVersion: 414, url: LATEST.bundleUrl, sha256: LATEST.bundleSha256, minShellVersion: 333 },
      apkUrl: URLS.apkUrl,
    })
    expect(await check({ active: 400, staged: 410, next: null })).toMatchObject({ status: 'live-download' })
  })

  it('is ready when the plugin has the bundle queued, also a newer one (AC2)', async () => {
    const ready = { status: 'live-ready', versionName: '0.7.0', bundleVersion: 414 }
    expect(await check({ active: 400, staged: 414, next: 414 })).toEqual(ready)
    // A release rolled back on the server: the queued 420 is still the newer one.
    expect(await check({ active: 400, staged: 420, next: 420 })).toEqual(ready)
  })

  it('offers the APK for a version the app no longer gets by itself (AC3)', async () => {
    // Given up after 3 failed downloads, a wrong sha256, or rolled back after the switch: staged, nothing queued.
    const failed = { status: 'live-failed', versionName: '0.7.0', apkUrl: URLS.apkUrl, apkFallback: true }
    expect(await check({ active: 400, staged: 414, next: null })).toEqual(failed)
    expect(await check({ active: 400, staged: 420, next: null })).toEqual(failed)
    // The plugin's pointer on an older bundle is no ready one.
    expect(await check({ active: 400, staged: 414, next: 410 })).toEqual(failed)
  })

  it('keeps the APK update when the shell is too old (AC4)', async () => {
    expect(
      await checkAppUpdate({ ...installed, build: 300 }, URLS, async () => LATEST, {
        active: 400,
        staged: null,
        next: null,
      }),
    ).toEqual({ status: 'available', versionName: '0.7.0', apkUrl: URLS.apkUrl, installedVersionName: '0.6.0' })
  })

  it('is current with the running version for the same or an older bundle (AC5)', async () => {
    const current = { status: 'current', versionName: '0.6.2' }
    expect(await check({ active: 414, staged: 414, next: 414 })).toEqual(current)
    expect(await check({ active: 420, staged: null, next: null })).toEqual(current)
    // Falls back to the APK's versionName before release versions.
    expect(
      await checkAppUpdate({ ...installed, runningVersion: null }, URLS, async () => LATEST, {
        active: 414,
        staged: null,
        next: null,
      }),
    ).toEqual({ status: 'current', versionName: '0.6.0' })
  })

  it('decides as before live updates in debug builds and for a version.json without a bundle', async () => {
    expect(await check(undefined)).toEqual({ status: 'current', versionName: '0.6.2' })
    const { bundleUrl: _url, ...withoutBundle } = LATEST
    expect(await check({ active: 400, staged: null, next: null }, withoutBundle as typeof LATEST)).toEqual({
      status: 'current',
      versionName: '0.6.2',
    })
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

describe('updateLabel (#736)', () => {
  it('shows installed → new for release versions', () => {
    expect(updateLabel('0.5.0', '0.6.0')).toBe('Update: 0.5.0 → 0.6.0')
  })

  it('keeps the old text for a version.json or an installed APK from before release versions', () => {
    expect(updateLabel('0.5.0', '2026.12.16-def5678')).toBe('Update auf 2026.12.16-def5678')
    expect(updateLabel('2026.12.14-0000001', '0.6.0')).toBe('Update auf 0.6.0')
    expect(updateLabel(null, '0.6.0')).toBe('Update auf 0.6.0')
  })

  it('keeps the old text for a new shell within one release', () => {
    expect(updateLabel('0.5.0', '0.5.0')).toBe('Update auf 0.5.0')
  })
})

describe('parseServerVersion (#736)', () => {
  it('reads version from /health', () => {
    expect(parseServerVersion({ status: 'ok', commit: 'abc', version: '0.4.0' })).toBe('0.4.0')
  })

  it('is null for a server without it', () => {
    for (const health of [{ status: 'ok', commit: 'abc' }, { version: '' }, { version: 4 }, null, 'ok']) {
      expect(parseServerVersion(health)).toBeNull()
    }
  })
})
