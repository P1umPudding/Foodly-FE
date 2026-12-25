// The mock's invite links (#873, #874, like Backend #868). `/invite/<token>` opens these without creating one first; any other
// token is unknown (404).
import { ApiError } from '../api/http'
import type {
  AcceptedInvite,
  Group,
  InvitePreview,
  Recipe,
  RecipeId,
  ShareInvite,
  ShareInviteInput,
  ShareTarget,
  User,
  UserId,
} from '../api/protocol'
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
  id: number
  token: string
  createdAt: string
  revoked: boolean
  recipeId: RecipeId
  role: InvitePreview['role']
  createdBy: UserId
  expiresAt: string | null
  maxUses: number | null
  usedBy: UserId[]
}

const RANK: Record<Role, number> = { other: 0, viewer: 1, editor: 2, owner: 3 }
const isActive = (invite: StoredInvite) =>
  !invite.revoked && (invite.expiresAt === null || Date.parse(invite.expiresAt) > Date.now())
export const MAX_INVITES = 20
const notFound = () => new ApiError('Invite not found', 404, 'NOT_FOUND', true)

export function createInvitesMock(data: Data, currentUser: UserId) {
  // User 1 only views recipes 3, 7 and 9; recipe 1 is theirs.
  let invites: StoredInvite[] = [
    { token: 'mock-einladung-eigene', recipeId: 1, createdBy: 1, maxUses: 5, usedBy: [2] },
    { token: MOCK_INVITE.open, recipeId: 3, createdBy: 2 },
    { token: MOCK_INVITE.alreadyIn, recipeId: 9, createdBy: 3, role: 'viewer' as const },
    { token: MOCK_INVITE.expired, recipeId: 3, createdBy: 2, expiresAt: '2026-01-31T12:00:00Z' },
    { token: MOCK_INVITE.usedUp, recipeId: 7, createdBy: 2, maxUses: 1, usedBy: [3] },
    { token: MOCK_INVITE.alreadyUsed, recipeId: 9, createdBy: 3, usedBy: [currentUser] },
  ].map((invite, i) => ({
    id: i + 1,
    role: 'editor' as const,
    createdAt: '2026-01-15T12:00:00Z',
    expiresAt: null,
    maxUses: null,
    usedBy: [],
    revoked: false,
    ...invite,
  }))

  const toWire = ({
    id,
    token,
    role,
    createdAt,
    createdBy,
    expiresAt,
    maxUses,
    usedBy,
  }: StoredInvite): ShareInvite => ({
    id,
    token,
    role,
    createdAt,
    createdBy,
    expiresAt,
    maxUses,
    uses: usedBy.length,
  })

  function requireManager({ id }: ShareTarget): void {
    const recipe = data.recipes.find((r) => r.id === id)
    if (!recipe) throw notFound()
    if (RANK[effectiveRole(recipe, data.groups, currentUser)] < RANK.editor)
      throw new ApiError('only owner and editors manage invites', 403, 'FORBIDDEN', true)
  }
  const activeOf = (target: ShareTarget) => invites.filter((i) => i.recipeId === target.id && isActive(i))

  function create(target: ShareTarget, { role, expiresAt, maxUses }: ShareInviteInput): ShareInvite {
    // Written so that an unparseable date (NaN) fails, too.
    if (expiresAt !== null && !(Date.parse(expiresAt) > Date.now()))
      throw new ApiError('expiresAt must be in the future', 400, 'BAD_REQUEST', true)
    if (maxUses !== null && !(Number.isInteger(maxUses) && maxUses >= 1 && maxUses <= 100))
      throw new ApiError('maxUses must be a whole number from 1 to 100', 422, 'UNPROCESSABLE', true)
    if (activeOf(target).length >= MAX_INVITES)
      throw new ApiError('a recipe has at most 20 active invite links', 409, 'CONFLICT', true)
    const id = Math.max(...invites.map((i) => i.id)) + 1
    const invite: StoredInvite = {
      id,
      token: `mock-einladung-${id}`,
      recipeId: target.id,
      role,
      createdAt: new Date().toISOString(),
      createdBy: currentUser,
      expiresAt,
      maxUses,
      usedBy: [],
      revoked: false,
    }
    invites = [invite, ...invites]
    return toWire(invite)
  }

  function revoke(target: ShareTarget, inviteId: number): void {
    const invite = invites.find((i) => i.id === inviteId && i.recipeId === target.id)
    if (!invite) throw notFound()
    invite.revoked = true
  }

  function open(token: string): { invite: StoredInvite; recipe: Recipe } {
    const invite = invites.find((i) => i.token === token)
    const recipe = invite && data.recipes.find((r) => r.id === invite.recipeId)
    if (!invite || !recipe) throw notFound()
    if (!isActive(invite)) throw new ApiError('invite expired or revoked', 410, 'LINK_GONE', true)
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
    const { token, target, input, inviteId } = payload as {
      token: string
      target: ShareTarget
      input: ShareInviteInput
      inviteId: number
    }
    switch (type) {
      case 'invites.list':
        requireManager(target)
        return activeOf(target).map(toWire)
      case 'invites.create':
        requireManager(target)
        return create(target, input)
      case 'invites.revoke':
        requireManager(target)
        return revoke(target, inviteId)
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
