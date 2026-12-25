import { expect, it } from 'vitest'
import source from './qrCode.ts?raw'

// A static import would put the library into the start bundle (#875).
it('loads the QR library only with the first code', () => {
  expect(source).toContain("await import('uqr')")
  expect(source).not.toMatch(/^import .*'uqr'/m)
})
