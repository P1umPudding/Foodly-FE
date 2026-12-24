import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Recipe, RecipeSyncState } from '../api/protocol'
import { skipMockLatency } from '../test/fastMock'
import { CURRENT_USER_ID, mockData, mockRequest } from './index'

const snapshot = structuredClone(mockData.recipes)
beforeEach(skipMockLatency)
afterEach(() => {
  vi.restoreAllMocks()
  mockData.recipes.splice(0, mockData.recipes.length, ...structuredClone(snapshot))
})

const mine = () => mockData.recipes.find((r) => r.owner === CURRENT_USER_ID)!
const states = () => mockRequest('recipes.syncState') as Promise<RecipeSyncState[]>
const stateOf = async (id: number) => (await states()).find((s) => s.id === id)!
const get = (id: number) => mockRequest('recipes.get', { id }) as Promise<Recipe>

describe('mock recipes.syncState (#625)', () => {
  it('lists every recipe by id, with the values the detail carries', async () => {
    const all = await states()
    expect(all.map((s) => s.id)).toEqual(mockData.recipes.map((r) => r.id).sort((a, b) => a - b))
    const { syncVersion, myRole, myAccessSince } = await get(all[0].id)
    expect(all[0]).toEqual({ id: all[0].id, syncVersion, myRole, myAccessSince })
    expect(await states()).toEqual(all)
  })

  it('raises the version with every visible change, also one by someone else, and nothing else', async () => {
    const recipe = mine()
    const id = recipe.id
    const others = async () => (await states()).filter((s) => s.id !== id)
    const before = await others()
    let version = (await stateOf(id)).syncVersion
    const raisedBy = async (change: () => unknown) => {
      await change()
      const next = (await stateOf(id)).syncVersion
      expect(next).toBeGreaterThan(version)
      version = next
    }
    await raisedBy(() => mockRequest('ratings.set', { id, rating: 2.25 }))
    await raisedBy(() => mockRequest('ratings.clear', { id }))
    await raisedBy(() => mockRequest('recipes.share', { id, list: 'editors', userIds: [2, 3] }))
    await raisedBy(() => (recipe.rating = [{ user: 3, rating: 1 }]))
    await raisedBy(() => (recipe.name = 'Von anderswo'))
    await raisedBy(() => mockRequest('recipes.transferOwner', { id, userId: 2 }))
    expect((await stateOf(id)).myRole).toBe('editor')
    expect(await others()).toEqual(before)
  })

  it('answers a write with the version it created', async () => {
    const rated = (await mockRequest('ratings.set', { id: mine().id, rating: 1.75 })) as Recipe
    expect(rated.syncVersion).toBe((await stateOf(rated.id)).syncVersion)
  })

  it('leaves out a deleted recipe', async () => {
    const { id } = mine()
    await mockRequest('recipes.delete', { id })
    expect((await states()).some((s) => s.id === id)).toBe(false)
  })
})
