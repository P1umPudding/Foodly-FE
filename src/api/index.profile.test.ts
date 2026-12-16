// Own profile over REST (#576): PATCH /users/me, PUT/DELETE /users/me/profile-picture.
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { foodly } from './index'
import { jsonResponse, seedSession } from '../test/auth'

vi.hoisted(() => vi.stubEnv('VITE_MOCK', ''))
afterAll(() => vi.unstubAllEnvs())

beforeEach(() => {
  seedSession()
})
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

const me = { id: 1, name: 'Kolja M.', email: 'k@example.com', profilePicture: null }

it('changes the name with PATCH /users/me and answers the user', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, me))
  await expect(foodly.updateMe({ name: 'Kolja M.' })).resolves.toEqual(me)
  const [url, init] = fetchSpy.mock.calls[0]
  expect(String(url)).toBe('/api/v1/users/me')
  expect(init?.method).toBe('PATCH')
  expect(JSON.parse(String(init?.body))).toEqual({ name: 'Kolja M.' })
})

it('rejects an empty name with the 422 the server sends', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    jsonResponse(422, { error: { code: 'UNPROCESSABLE', message: 'name must not be empty' } }),
  )
  await expect(foodly.updateMe({ name: '' })).rejects.toMatchObject({ status: 422 })
})

it('sends the picture as raw bytes with its content type and answers the new hash', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200, { profilePicture: 'b7e2' }))
  const image = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], { type: 'image/webp' })
  await expect(foodly.setProfilePicture(image)).resolves.toBe('b7e2')
  const [url, init] = fetchSpy.mock.calls[0]
  expect(String(url)).toBe('/api/v1/users/me/profile-picture')
  expect(init?.method).toBe('PUT')
  expect(init?.body).toBe(image)
  expect((init?.headers as Record<string, string>)['Content-Type']).toBe('image/webp')
})

it('removes the picture with DELETE', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }))
  await expect(foodly.deleteProfilePicture()).resolves.toBeUndefined()
  const [url, init] = fetchSpy.mock.calls[0]
  expect([init?.method, String(url)]).toEqual(['DELETE', '/api/v1/users/me/profile-picture'])
})
