import { describe, expect, it } from 'vitest'
import type { AcceptedInvite, InvitePreview, Recipe } from '../api/protocol'
import { mockData, mockRequest } from './index'
import { MOCK_INVITE } from './invites'

const preview = (token: string) => mockRequest('invites.preview', { token }) as Promise<InvitePreview>
const accept = (token: string) => mockRequest('invites.accept', { token }) as Promise<AcceptedInvite>

describe('mock invites (#873)', () => {
  it('previews an invite without ids of people, and tells apart gone and unknown ones', async () => {
    const invite = await preview(MOCK_INVITE.open)
    expect(invite).toMatchObject({ kind: 'recipe', role: 'editor', recipeCount: null })
    expect(invite.title).toBe(mockData.recipes.find((r) => r.id === 3)?.name)
    expect(Object.keys(invite.inviter)).toEqual(['displayName'])
    await expect(preview(MOCK_INVITE.expired)).rejects.toMatchObject({ status: 410, code: 'LINK_GONE' })
    await expect(preview('nope')).rejects.toMatchObject({ status: 404 })
  })

  it('gives the role once and changes nothing the second time', async () => {
    await expect(accept(MOCK_INVITE.open)).resolves.toEqual({ kind: 'recipe', id: 3, role: 'editor', changed: true })
    const recipe = (await mockRequest('recipes.get', { id: 3 })) as Recipe
    expect(recipe).toMatchObject({ myRole: 'editor', editors: [1], viewers: [] })
    await expect(accept(MOCK_INVITE.open)).resolves.toMatchObject({ role: 'editor', changed: false })
  })

  it('refuses like the backend and leaves someone with a role alone', async () => {
    await expect(accept(MOCK_INVITE.alreadyIn)).resolves.toMatchObject({ role: 'viewer', changed: false })
    await expect(accept(MOCK_INVITE.usedUp)).rejects.toMatchObject({ status: 410, code: 'INVITE_USED_UP' })
    await expect(accept(MOCK_INVITE.alreadyUsed)).rejects.toMatchObject({ status: 409, code: 'INVITE_ALREADY_USED' })
    await expect(accept(MOCK_INVITE.expired)).rejects.toMatchObject({ status: 410, code: 'LINK_GONE' })
  })
})
