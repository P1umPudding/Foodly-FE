import { afterEach, describe, expect, it, vi } from 'vitest'
import { CURRENT_USER_ID, mockData, mockRequest } from './index'
import { ApiError } from '../api/http'

vi.useFakeTimers({ shouldAdvanceTime: true })

const snapshot = structuredClone(mockData.recipes)
afterEach(() => {
  mockData.recipes.splice(0, mockData.recipes.length, ...structuredClone(snapshot))
})

const mine = () => mockData.recipes.find((r) => r.owner === CURRENT_USER_ID)!
const foreign = () => mockData.recipes.find((r) => r.owner !== CURRENT_USER_ID)!

describe('mock recipes.share (#480)', () => {
  it('replaces one list and moves users out of the other', async () => {
    const recipe = mine()
    await mockRequest('recipes.share', { id: recipe.id, list: 'viewers', userIds: [2, 3, 2] })
    const members = await mockRequest('recipes.share', { id: recipe.id, list: 'editors', userIds: [2] })
    expect(members).toEqual({ editors: [2], viewers: [3] })
    expect(recipe.editors).toEqual([2])
    expect(recipe.viewers).toEqual([3])
  })

  it('refuses non-owners, the owner in the list and unknown users like the backend', async () => {
    await expect(
      mockRequest('recipes.share', { id: foreign().id, list: 'viewers', userIds: [] }),
    ).rejects.toMatchObject({ status: 403 })
    const id = mine().id
    for (const userIds of [[CURRENT_USER_ID], [999]]) {
      const error: unknown = await mockRequest('recipes.share', { id, list: 'viewers', userIds }).catch((e) => e)
      expect(error).toBeInstanceOf(ApiError)
      expect((error as ApiError).status).toBe(422)
    }
  })
})

describe('mock recipes.transferOwner (#553)', () => {
  it('makes the editor the owner and the owner an editor, viewers stay', async () => {
    const recipe = mine()
    await mockRequest('recipes.share', { id: recipe.id, list: 'editors', userIds: [2] })
    await mockRequest('recipes.share', { id: recipe.id, list: 'viewers', userIds: [3] })
    const answer = (await mockRequest('recipes.transferOwner', { id: recipe.id, userId: 2 })) as typeof recipe
    expect(answer).toMatchObject({ owner: 2, editors: [CURRENT_USER_ID], viewers: [3] })
    expect(recipe.owner).toBe(2)
    // Now an editor, the former owner may not hand it on again.
    await expect(
      mockRequest('recipes.transferOwner', { id: recipe.id, userId: CURRENT_USER_ID }),
    ).rejects.toMatchObject({
      status: 403,
    })
  })

  it('refuses non-owners, the owner, viewers and strangers like the backend', async () => {
    await expect(mockRequest('recipes.transferOwner', { id: foreign().id, userId: 2 })).rejects.toMatchObject({
      status: 403,
    })
    const recipe = mine()
    await mockRequest('recipes.share', { id: recipe.id, list: 'viewers', userIds: [3] })
    for (const userId of [CURRENT_USER_ID, 3, 999]) {
      await expect(mockRequest('recipes.transferOwner', { id: recipe.id, userId })).rejects.toMatchObject({
        status: 422,
      })
    }
  })
})

describe('mock users.search', () => {
  it('matches names case-insensitively and never returns the current user', async () => {
    expect(await mockRequest('users.search', { q: 'ma' })).toEqual([{ id: 2, name: 'Mara', profilePicture: null }])
    expect(await mockRequest('users.search', { q: 'kol' })).toEqual([])
  })
})
