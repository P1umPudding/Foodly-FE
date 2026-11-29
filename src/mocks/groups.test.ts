import { describe, expect, it } from 'vitest'
import { mockRequest } from './index'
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
