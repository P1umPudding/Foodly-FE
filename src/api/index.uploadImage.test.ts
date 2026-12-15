// foodly.uploadImage (#524): REST sends the shrunk photo, not the original, so every upload path gets it.
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.doUnmock('./shrinkImage')
})

it('REST: POST /images carries the shrunk blob', async () => {
  const original = new Blob([new Uint8Array(5000)], { type: 'image/jpeg' })
  const shrunk = new Blob([new Uint8Array(500)], { type: 'image/jpeg' })
  const shrinkImage = vi.fn().mockResolvedValue(shrunk)
  vi.doMock('./shrinkImage', () => ({ shrinkImage }))
  vi.stubEnv('VITE_MOCK', '')
  vi.resetModules()
  const { foodly } = await import('./index')
  const stored = { id: 9, hash: 'a'.repeat(64), name: null }
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(JSON.stringify(stored), { status: 201 }))

  await expect(foodly.uploadImage(original)).resolves.toEqual(stored)
  expect(shrinkImage).toHaveBeenCalledWith(original)
  const [path, init] = fetchSpy.mock.calls[0]
  expect(String(path)).toMatch(/\/images$/)
  expect(init?.body).toBe(shrunk)
})
