// The mock's invite links (#873, like Backend #868). `/invite/<token>` opens these without creating one first; any other
// token is unknown (404).
import { ApiError } from '../api/http'
import type { AcceptedInvite, Group, InvitePreview, Recipe, RecipeId, User, UserId } from '../api/protocol'
import type { Role } from '../api/views'
import { effectiveRole } from './access'

export const MOCK_INVITE = {
  open: 'mock-einladung',
  alreadyIn: 'mock-einladung-dabei',
  expired: 'mock-einladung-abgelaufen',
  usedUp: 'mock-einladung-voll',
  alreadyUsed: 'mock-einladung-genutzt',
}

type Data = { users: User[]; groups: Group[]; recipes: Recipe[] }
type StoredInvite = {
  token: string
  recipeId: RecipeId
  role: InvitePreview['role']
  createdBy: UserId
  expiresAt: string | null
  maxUses: number | null
  usedBy: UserId[]
}

const RANK: Record<Role, number> = { other: 0, viewer: 1, editor: 2, owner: 3 }
const notFound = () => new ApiError('Invite not found', 404, 'NOT_FOUND', true)

export function createInvitesMock(data: Data, currentUser: UserId) {
  // User 1 only views recipes 3, 7 and 9.
  const invites: StoredInvite[] = [
    { token: MOCK_INVITE.open, recipeId: 3, createdBy: 2 },
    { token: MOCK_INVITE.alreadyIn, recipeId: 9, createdBy: 3, role: 'viewer' as const },
    { token: MOCK_INVITE.expired, recipeId: 3, createdBy: 2, expiresAt: '2026-01-31T12:00:00Z' },
    { token: MOCK_INVITE.usedUp, recipeId: 7, createdBy: 2, maxUses: 1, usedBy: [3] },
    { token: MOCK_INVITE.alreadyUsed, recipeId: 9, createdBy: 3, usedBy: [currentUser] },
  ].map((invite) => ({ role: 'editor' as const, expiresAt: null, maxUses: null, usedBy: [], ...invite }))

  function open(token: string): { invite: StoredInvite; recipe: Recipe } {
    const invite = invites.find((i) => i.token === token)
    const recipe = invite && data.recipes.find((r) => r.id === invite.recipeId)
    if (!invite || !recipe) throw notFound()
    if (invite.expiresAt !== null && Date.parse(invite.expiresAt) <= Date.now())
      throw new ApiError('invite expired or revoked', 410, 'LINK_GONE', true)
    return { invite, recipe }
  }

  function preview(token: string): InvitePreview {
    const { invite, recipe } = open(token)
    return {
      kind: 'recipe',
      title: recipe.name,
      image: recipe.mainImage,
      recipeCount: null,
      role: invite.role,
      inviter: { displayName: data.users.find((u) => u.id === invite.createdBy)?.name ?? '' },
      expiresAt: invite.expiresAt,
    }
  }

  function accept(token: string): AcceptedInvite {
    const { invite, recipe } = open(token)
    const before = effectiveRole(recipe, data.groups, currentUser)
    if (before !== 'other' && RANK[before] >= RANK[invite.role])
      return { kind: 'recipe', id: recipe.id, role: before, changed: false }
    if (invite.usedBy.includes(currentUser)) throw new ApiError('invite already used', 409, 'INVITE_ALREADY_USED', true)
    if (invite.maxUses !== null && invite.usedBy.length >= invite.maxUses)
      throw new ApiError('invite used up', 410, 'INVITE_USED_UP', true)
    invite.usedBy.push(currentUser)
    recipe.viewers = recipe.viewers.filter((id) => id !== currentUser)
    const list = invite.role === 'editor' ? 'editors' : 'viewers'
    recipe[list] = [...recipe[list], currentUser].sort((a, b) => a - b)
    return { kind: 'recipe', id: recipe.id, role: invite.role, changed: true }
  }

  function handle(type: string, payload: unknown): unknown {
    const { token } = payload as { token: string }
    switch (type) {
      case 'invites.preview':
        return preview(token)
      case 'invites.accept':
        return accept(token)
      default:
        throw new Error(`Unknown mock request: ${type}`)
    }
  }

  return { handle }
}
