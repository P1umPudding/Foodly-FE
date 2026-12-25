// Lives next to the deploy test: it needs node:crypto and node:fs, which src/ is not type-checked against.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { apiOrigin, headersFile, inlineScripts } from '../src/securityHeaders'

const indexHtml = readFileSync('index.html', 'utf8')
const sha256 = (s: string) => createHash('sha256').update(s).digest('base64')

describe('security headers (#498)', () => {
  it('hashes exactly the inline theme script of index.html', () => {
    const scripts = inlineScripts(indexHtml)
    expect(scripts).toHaveLength(1)
    expect(scripts[0]).toContain("localStorage.getItem('foodly-theme')")
    const expected = sha256(scripts[0])
    expect(headersFile(indexHtml, undefined, sha256)).toContain(`script-src 'self' 'sha256-${expected}';`)
  })

  it('allows an absolute API origin for images and requests, without its path', () => {
    const file = headersFile(indexHtml, 'https://api.example.de/api/v1', sha256)
    expect(file).toContain("img-src 'self' blob: data: https://api.example.de;")
    expect(file).toContain("connect-src 'self' https://api.example.de;")
  })

  it.each([undefined, '', '/api/v1'])('uses only self for the API URL %j', (url) => {
    expect(apiOrigin(url)).toBeNull()
  })

  it('sends every header for all paths', () => {
    const file = headersFile(indexHtml, '/api/v1', sha256)
    expect(file.split('\n')[0]).toBe('/*')
    for (const header of [
      "Content-Security-Policy: default-src 'self';",
      "connect-src 'self';",
      "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'X-Frame-Options: DENY',
      'Strict-Transport-Security: max-age=31536000',
      'Permissions-Policy: camera=(self), screen-wake-lock=(self), geolocation=(), microphone=(self)',
      'Referrer-Policy: strict-origin-when-cross-origin',
      'X-Content-Type-Options: nosniff',
    ])
      expect(file).toContain(header)
  })

  it('serves the APK with its type, version.json uncached from any origin (#560), and keeps public links out of search engines (#516)', () => {
    const lines = headersFile(indexHtml, '/api/v1', sha256).split('\n')
    const rule = (path: string) => {
      const rest = lines.slice(lines.indexOf(path) + 1)
      return rest.slice(
        0,
        rest.findIndex((line) => !line.startsWith('  ')),
      )
    }
    expect(rule('/r/*')).toEqual(['  X-Robots-Tag: noindex'])
    expect(rule('/c/*')).toEqual(['  X-Robots-Tag: noindex'])
    expect(rule('/invite/*')).toEqual(['  X-Robots-Tag: noindex'])
    expect(rule('/app/foodly.apk')).toEqual(['  Content-Type: application/vnd.android.package-archive'])
    expect(rule('/app/version.json')).toEqual(['  Cache-Control: no-cache', '  Access-Control-Allow-Origin: *'])
  })
})
