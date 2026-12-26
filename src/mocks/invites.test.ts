import { describe, expect, it } from 'vitest'
import type {
  AcceptedInvite,
  InvitePreview,
  Recipe,
  ShareInvite,
  ShareInviteInput,
  UserCategory,
} from '../api/protocol'
import { mockData, mockRequest } from './index'
import { MAX_INVITES, MOCK_INVITE } from './invites'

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

describe('mock invites of a recipe (#874)', () => {
  const target = (id: number) => ({ kind: 'recipe' as const, id })
  const list = (id: number) => mockRequest('invites.list', { target: target(id) }) as Promise<ShareInvite[]>
  const create = (id: number, input: Partial<ShareInviteInput> = {}) =>
    mockRequest('invites.create', {
      target: target(id),
      input: { role: 'viewer', expiresAt: null, maxUses: null, ...input },
    }) as Promise<ShareInvite>

  it('creates, lists newest first and takes back', async () => {
    const first = await create(4)
    const second = await create(4, { role: 'editor', maxUses: 3 })
    expect(await list(4)).toEqual([second, first])
    expect(second).toMatchObject({ role: 'editor', maxUses: 3, uses: 0, createdBy: 1 })
    await mockRequest('invites.revoke', { target: target(4), inviteId: first.id })
    expect(await list(4)).toEqual([second])
    await expect(preview(first.token)).rejects.toMatchObject({ status: 410, code: 'LINK_GONE' })
    await expect(create(4, { maxUses: 101 })).rejects.toMatchObject({ status: 422 })
    await expect(create(4, { expiresAt: '2020-01-01T00:00:00Z' })).rejects.toMatchObject({ status: 400 })
  })

  it('stops at the limit and refuses viewers', async () => {
    for (let i = 0; i < MAX_INVITES; i++) await create(5)
    await expect(create(5)).rejects.toMatchObject({ status: 409 })
    await expect(list(7)).rejects.toMatchObject({ status: 403 })
  }, 20_000)
})

describe('mock invites to a category (#882)', () => {
  const list = async () => (await mockRequest('categories.list', { include: 'shared' })) as UserCategory[]

  it('previews it with its colour, and without as the backend answers until #949', async () => {
    expect(await preview(MOCK_INVITE.category)).toMatchObject({
      kind: 'category',
      title: 'Sonntagsküche',
      image: null,
      recipeCount: 3,
      color: '#0ea5e9',
    })
    expect(await preview(MOCK_INVITE.categoryWithoutColor)).not.toHaveProperty('color')
    expect(await preview(MOCK_INVITE.alreadyIn)).toMatchObject({ kind: 'recipe', color: null })
  })

  it('lets in, and raises a viewer to editor', async () => {
    expect((await list()).map((c) => c.id)).not.toContain(8)
    await expect(accept(MOCK_INVITE.category)).resolves.toEqual({
      kind: 'category',
      id: 8,
      role: 'editor',
      changed: true,
    })
    expect((await list()).find((c) => c.id === 8)).toMatchObject({ myRole: 'editor' })
    await expect(accept(MOCK_INVITE.category)).resolves.toMatchObject({ changed: false })
    await accept(MOCK_INVITE.categoryWithoutColor)
    expect((await list()).find((c) => c.id === 6)).toMatchObject({ myRole: 'editor' })
  })

  it('is managed by the owner only', async () => {
    const target = (id: number) => ({ kind: 'category' as const, id })
    const input = { role: 'viewer', expiresAt: null, maxUses: null }
    const made = await mockRequest('invites.create', { target: target(7), input })
    expect(await mockRequest('invites.list', { target: target(7) })).toEqual([made])
    // Recipe 7 is another thing.
    await expect(mockRequest('invites.list', { target: target(5) })).rejects.toMatchObject({ status: 403 })
  })
})
