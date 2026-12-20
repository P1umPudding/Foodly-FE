import { describe, expect, it } from 'vitest'
import swSource from '../public/sw.js?raw'
import { securityHeaders } from './securityHeaders'
import { injectPrecache, precacheList } from './swPrecache'

describe('precacheList', () => {
  it('lists the shell, every chunk and asset, and the shell files from public/', () => {
    const bundle = [
      'index.html',
      'assets/index-a.js',
      'assets/CookMode-b.js',
      'assets/index-c.css',
      'assets/x.js.map',
      'app/version.json',
    ]
    const publicFiles = [
      'sw.js',
      '_redirects',
      'manifest.webmanifest',
      'favicon.svg',
      'icons/icon-192.png',
      'recipes/1.png',
    ]
    expect(precacheList(bundle, publicFiles)).toEqual([
      './',
      'assets/CookMode-b.js',
      'assets/index-a.js',
      'assets/index-c.css',
      'favicon.svg',
      'icons/icon-192.png',
      'manifest.webmanifest',
    ])
  })

  it('never takes the tag icons (#767): ~9 000 files the worker caches on demand', () => {
    const publicFiles = [
      'icons/icon-192.png',
      'tag-icons/manifest.json',
      'tag-icons/lucide/apple.svg',
      'tag-icons/fluent/1f34e.svg',
      'tag-icons/index/kochen.0123456789.json',
    ]
    const list = precacheList(['index.html', 'tag-icons/manifest.json'], publicFiles)
    expect(list.filter((f) => f.includes('tag-icons'))).toEqual([])
    expect(list).toContain('icons/icon-192.png')
  })
})

describe('injectPrecache', () => {
  it('fills build id and list into the worker template', () => {
    const out = injectPrecache(swSource, 'abc123', ['./', 'assets/a.js'], 'set0123')
    expect(out).toContain('const BUILD_ID = /* build-id */ "abc123"')
    expect(out).toContain('const PRECACHE = /* precache */ ["./","assets/a.js"]')
    expect(out).toContain('const ICON_SET = /* icon-set */ "set0123"')
  })

  it('fails the build when the template lost a marker', () => {
    expect(() => injectPrecache('const BUILD_ID = 1', 'x', [], 's')).toThrow(/marker/)
  })
})

describe('securityHeaders', () => {
  it('lets the worker see new versions and caches hashed bundles for good', () => {
    const headers = securityHeaders({ scriptHashes: [], api: null })
    expect(headers).toContain("worker-src 'self'")
    expect(headers).toMatch(/\/sw\.js\n {2}Cache-Control: no-cache/)
    expect(headers).toMatch(/\/index\.html\n {2}Cache-Control: no-cache/)
    expect(headers).toMatch(/\/assets\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/)
  })
})
