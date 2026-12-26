// Cloudflare Pages `_headers` for the web build (#498), written into dist/ by the plugin in vite.config.ts. Pure
// functions on strings, so they run in the Vite config (Node) and in tests alike; the native build gets no file.

// The CSP hashes every classic inline script of the built index.html (today only the theme script). Module scripts
// with a src are covered by 'self'.
export function inlineScripts(html: string): string[] {
  return (
    [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
      .filter(([, attrs = '']) => !/\bsrc\s*=/i.test(attrs))
      // The HTML parser turns CRLF into LF before the browser hashes the script (a Windows checkout with autocrlf).
      .map(([, , body]) => body.replace(/\r\n?/g, '\n'))
  )
}

// An absolute VITE_API_URL is another origin the app loads from; a relative one (the default `/api/v1`) is 'self'.
export function apiOrigin(apiUrl: string | undefined): string | null {
  if (!apiUrl || !/^https?:\/\//i.test(apiUrl)) return null
  return new URL(apiUrl).origin
}

export function securityHeaders({ scriptHashes, api }: { scriptHashes: string[]; api: string | null }): string {
  const self = (...extra: (string | null)[]) => ["'self'", ...extra].filter(Boolean).join(' ')
  const csp = [
    "default-src 'self'",
    `script-src ${self(...scriptHashes)}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${self('blob:', 'data:', api)}`,
    `connect-src ${self(api)}`,
    "font-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
  return [
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  X-Frame-Options: DENY',
    '  Strict-Transport-Security: max-age=31536000',
    '  Permissions-Policy: camera=(self), screen-wake-lock=(self), geolocation=(), microphone=(self)',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  X-Content-Type-Options: nosniff',
    // The Android APK (#560, scripts/build-apk.sh). version.json is read by the app from its own origin.
    '/app/foodly.apk',
    '  Content-Type: application/vnd.android.package-archive',
    '/app/version.json',
    '  Cache-Control: no-cache',
    '  Access-Control-Allow-Origin: *',
    // Public links (#516, #881) and invites (#873) are for whoever has them, not for search engines.
    ...['/r/*', '/c/*', '/invite/*'].flatMap((path) => [path, '  X-Robots-Tag: noindex']),
    // The app-shell worker (#539) must see a new index.html and sw.js at once; hashed bundles never change.
    // Separate paths: Cloudflare joins the values of every matching rule, so `/*` gets no Cache-Control.
    ...['/', '/index.html', '/sw.js'].flatMap((path) => [path, '  Cache-Control: no-cache']),
    '/assets/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
  ].join('\n')
}

// `sha256Base64` comes from the caller (node:crypto in the Vite config): this file is type-checked against the DOM
// libs only, and jsdom has no crypto.subtle.
export function headersFile(
  indexHtml: string,
  apiUrl: string | undefined,
  sha256Base64: (s: string) => string,
): string {
  const scriptHashes = inlineScripts(indexHtml).map((script) => `'sha256-${sha256Base64(script)}'`)
  return securityHeaders({ scriptHashes, api: apiOrigin(apiUrl) })
}
