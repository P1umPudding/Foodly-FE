import { afterEach, describe, expect, it } from 'vitest'
import { mockData, mockRequest } from './index'
import type { ApiError } from '../api/http'
import type { Group } from '../api/protocol'

describe('mock groups', () => {
  it('lists only the groups user 1 owns or is a member of', async () => {
    const groups = (await mockRequest('groups.list')) as Group[]
    expect(groups.map((g) => g.id).sort()).toEqual([1, 2])
  })

  it('gets a group of the user, and null for an unknown or foreign one', async () => {
    expect(((await mockRequest('groups.get', { id: 1 })) as Group).name).toBe('WG Küche')
    expect(await mockRequest('groups.get', { id: 3 })).toBeNull()
    expect(await mockRequest('groups.get', { id: 999 })).toBeNull()
  })
})

describe('mock group writes and filters.group (#481)', () => {
  const snapshot = structuredClone(mockData.groups)
  afterEach(() => {
    mockData.groups.splice(0, mockData.groups.length, ...structuredClone(snapshot))
  })

  it('creates, renames, changes members and deletes like the backend', async () => {
    const created = (await mockRequest('groups.create', { input: { name: ' Laufen ', members: [3, 2, 3] } })) as Group
    expect(created).toMatchObject({ name: 'Laufen', owner: 1, members: [2, 3] })
    const renamed = (await mockRequest('groups.update', { id: created.id, input: { name: 'Lauftreff' } })) as Group
    expect(renamed).toMatchObject({ name: 'Lauftreff', members: [2, 3] })
    const changed = (await mockRequest('groups.update', { id: created.id, input: { members: [2] } })) as Group
    expect(changed).toMatchObject({ name: 'Lauftreff', members: [2] })
    await mockRequest('groups.delete', { id: created.id })
    expect(await mockRequest('groups.get', { id: created.id })).toBeNull()
  })

  it('refuses invalid input, members and strangers', async () => {
    const status = (p: Promise<unknown>) =>
      p.then(
        () => 200,
        (e: ApiError) => e.status,
      )
    expect(await status(mockRequest('groups.create', { input: { name: '  ', members: [] } }))).toBe(422)
    expect(await status(mockRequest('groups.create', { input: { name: 'x'.repeat(61), members: [] } }))).toBe(422)
    expect(await status(mockRequest('groups.create', { input: { name: 'G', members: [1] } }))).toBe(422)
    expect(await status(mockRequest('groups.create', { input: { name: 'G', members: [99] } }))).toBe(422)
    // Group 2 belongs to Mara (user 1 is a member), group 3 is a stranger's.
    expect(await status(mockRequest('groups.update', { id: 2, input: { name: 'Meins' } }))).toBe(403)
    expect(await status(mockRequest('groups.delete', { id: 2 }))).toBe(403)
    expect(await status(mockRequest('groups.delete', { id: 3 }))).toBe(404)
  })

  it('searches the recipes shared with a group, not those its people see one by one; an unknown group is 404', async () => {
    const page = (await mockRequest('recipes.search', { query: { filters: { group: 1 } }, page: 1 })) as {
      items: { id: number }[]
    }
    expect(page.items.map((r) => r.id).sort((a, b) => a - b)).toEqual([2, 6, 14])
    await expect(mockRequest('recipes.search', { query: { filters: { group: 3 } }, page: 1 })).rejects.toMatchObject({
      status: 404,
    })
  })
})
