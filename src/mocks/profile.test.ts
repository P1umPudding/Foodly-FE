// The mock's own-profile routes (#576) behave like the backend's.
import { afterEach, expect, it } from 'vitest'
import { CURRENT_USER_ID, mockData, mockRequest } from './index'
import type { ApiError } from '../api/http'
import type { User } from '../api/protocol'

const snapshot = structuredClone(mockData.users)
afterEach(() => {
  mockData.users.splice(0, mockData.users.length, ...structuredClone(snapshot))
})

const me = () => mockRequest('me') as Promise<User>
const status = (p: Promise<unknown>) =>
  p.then(
    () => 200,
    (e: ApiError) => e.status,
  )

it('changes the trimmed name and rejects an empty or too long one with 422', async () => {
  expect(await mockRequest('users.updateMe', { input: { name: '  Kolja M. ' } })).toMatchObject({ name: 'Kolja M.' })
  expect((await me()).name).toBe('Kolja M.')
  expect(await status(mockRequest('users.updateMe', { input: { name: '  ' } }))).toBe(422)
  expect(await status(mockRequest('users.updateMe', { input: { name: 'x'.repeat(61) } }))).toBe(422)
  expect((await me()).name).toBe('Kolja M.')
})

it('sets and removes the picture; an empty body is 422', async () => {
  const { profilePicture } = (await mockRequest('users.setProfilePicture', { size: 1200 })) as {
    profilePicture: string
  }
  expect((await me()).profilePicture).toBe(profilePicture)
  expect((await mockRequest('users.get', { ids: [CURRENT_USER_ID] })) as User[]).toMatchObject([{ profilePicture }])
  await mockRequest('users.deleteProfilePicture')
  expect((await me()).profilePicture).toBeNull()
  expect(await status(mockRequest('users.setProfilePicture', { size: 0 }))).toBe(422)
})
