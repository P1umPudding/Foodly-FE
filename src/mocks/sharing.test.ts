import { afterEach, describe, expect, it, vi } from 'vitest'
import { CURRENT_USER_ID, mockData, mockRequest } from './index'
import { ApiError } from '../api/http'
import type { Group, Recipe } from '../api/protocol'

vi.useFakeTimers({ shouldAdvanceTime: true })

const snapshot = structuredClone(mockData.recipes)
const groups = structuredClone(mockData.groups)
afterEach(() => {
  mockData.groups.splice(0, mockData.groups.length, ...structuredClone(groups))
  mockData.recipes.splice(0, mockData.recipes.length, ...structuredClone(snapshot))
})

const mine = () => mockData.recipes.find((r) => r.owner === CURRENT_USER_ID)!
const foreign = () => mockData.recipes.find((r) => r.owner !== CURRENT_USER_ID)!

describe('mock recipes.share (#480)', () => {
  it('replaces one list and moves users out of the other', async () => {
    const recipe = mine()
    await mockRequest('recipes.share', { id: recipe.id, list: 'viewers', userIds: [2, 3, 2] })
    const members = await mockRequest('recipes.share', { id: recipe.id, list: 'editors', userIds: [2] })
    expect(members).toEqual({ editors: [2], viewers: [3], editorGroups: [], viewerGroups: [] })
    expect(recipe.editors).toEqual([2])
    expect(recipe.viewers).toEqual([3])
  })

  it('refuses people without access, the owner in the list and unknown users like the backend', async () => {
    const stranger = foreign()
    Object.assign(stranger, { editors: [], viewers: [], editorGroups: [], viewerGroups: [] })
    await expect(mockRequest('recipes.share', { id: stranger.id, list: 'viewers', userIds: [] })).rejects.toMatchObject(
      { status: 403 },
    )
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

describe('mock group shares and rights by role (Backend #598/#599)', () => {
  // User 1's groups: 1 (own: 2, 3) and 2 (Mara's). Group 3 is someone else's.
  const shared = (over: Partial<Recipe>) =>
    Object.assign(foreign(), { owner: 2, editors: [], viewers: [], editorGroups: [], viewerGroups: [], ...over })
  const share = (id: number, list: 'editors' | 'viewers', userIds: number[]) =>
    mockRequest('recipes.share', { id, list, userIds })
  const shareGroups = (id: number, editors: number[], viewers: number[]) =>
    mockRequest('recipes.shareGroups', { id, input: { editors, viewers } })
  const get = (id: number) => mockRequest('recipes.get', { id }) as Promise<Recipe>

  it('gives the group’s role to its people, the highest one wins', async () => {
    const recipe = shared({ viewers: [1] })
    expect((await get(recipe.id)).myRole).toBe('viewer')
    recipe.editorGroups = [2]
    expect((await get(recipe.id)).myRole).toBe('editor')
    recipe.viewers = []
    recipe.editorGroups = [3]
    await expect(get(recipe.id)).rejects.toMatchObject({ status: 403 })
  })

  it('replaces both group lists and refuses overlaps and unknown groups', async () => {
    const { id } = mine()
    await expect(shareGroups(id, [2], [1, 1])).resolves.toMatchObject({ editorGroups: [2], viewerGroups: [1] })
    await expect(shareGroups(id, [1], [1])).rejects.toMatchObject({ status: 422 })
    await expect(shareGroups(id, [], [3])).rejects.toMatchObject({ status: 422 })
    // Already shared in that role, a group the caller can't see may stay but not change its role.
    mine().viewerGroups = [3]
    await expect(shareGroups(id, [], [3])).resolves.toMatchObject({ viewerGroups: [3] })
    await expect(shareGroups(id, [3], [])).rejects.toMatchObject({ status: 422 })
  })

  it('lets an editor change everything, also one through a group', async () => {
    const { id } = shared({ editorGroups: [2], viewers: [3] })
    await expect(share(id, 'editors', [3])).resolves.toMatchObject({ editors: [3], viewers: [] })
    await expect(shareGroups(id, [2], [1])).resolves.toMatchObject({ editorGroups: [2], viewerGroups: [1] })
  })

  it('lets a viewer only add viewers and viewer groups', async () => {
    const { id } = shared({ viewers: [1], editors: [3], editorGroups: [3], viewerGroups: [2] })
    for (const refused of [
      () => share(id, 'editors', [3, 4]),
      () => share(id, 'viewers', []),
      () => share(id, 'viewers', [1, 3]),
      () => shareGroups(id, [3], []),
      () => shareGroups(id, [3, 1], [2]),
      () => shareGroups(id, [], [2, 1]),
    ])
      await expect(refused()).rejects.toMatchObject({ status: 403 })
    await expect(share(id, 'editors', [3])).resolves.toMatchObject({ editors: [3] })
    await expect(shareGroups(id, [3], [2, 1])).resolves.toMatchObject({ editorGroups: [3], viewerGroups: [1, 2] })
  })

  it('ends the access with the group: leaving it, deleting it', async () => {
    const recipe = shared({ viewerGroups: [2] })
    await expect(mockRequest('recipes.leave', { id: recipe.id })).rejects.toMatchObject({ status: 409 })
    await mockRequest('groups.leave', { id: 2 })
    await expect(get(recipe.id)).rejects.toMatchObject({ status: 403 })

    const own = (await mockRequest('groups.create', { input: { name: 'Neu', members: [2] } })) as Group
    recipe.viewerGroups = [own.id]
    expect((await get(recipe.id)).myRole).toBe('viewer')
    await mockRequest('groups.delete', { id: own.id })
    expect(recipe.viewerGroups).toEqual([])
  })
})
