// The mock's invite links (#873, #874, like Backend #868). `/invite/<token>` opens these without creating one first; any other
// token is unknown (404).
import { ApiError } from '../api/http'
import type {
  AcceptedInvite,
  InvitePreview,
  Recipe,
  ShareInvite,
  ShareInviteInput,
  ShareTarget,
  User,
  UserId,
} from '../api/protocol'
import type { Role } from '../api/views'
import {
  categoryRole,
  countingRows,
  effectiveRole,
  requireLinkManager,
  type AccessData,
  type MockCategory,
} from './access'

export const MOCK_INVITE = {
  open: 'mock-einladung',
  alreadyIn: 'mock-einladung-dabei',
  expired: 'mock-einladung-abgelaufen',
  usedUp: 'mock-einladung-voll',
  alreadyUsed: 'mock-einladung-genutzt',
  // Category 8, which user 1 isn't in.
  category: 'mock-einladung-kategorie',
  // Category 6, which user 1 only views, answered as by a backend without the colours (#949).
  categoryWithoutColor: 'mock-einladung-kategorie-ohne-farbe',
}

type Data = AccessData & { users: User[] }
type StoredInvite = {
  id: number
  token: string
  createdAt: string
  revoked: boolean
  target: ShareTarget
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
  const recipe = (id: number): ShareTarget => ({ kind: 'recipe', id })
  const category = (id: number): ShareTarget => ({ kind: 'category', id })
  let invites: StoredInvite[] = [
    { token: 'mock-einladung-eigene', target: recipe(1), createdBy: 1, maxUses: 5, usedBy: [2] },
    { token: MOCK_INVITE.open, target: recipe(3), createdBy: 2 },
    { token: MOCK_INVITE.alreadyIn, target: recipe(9), createdBy: 3, role: 'viewer' as const },
    { token: MOCK_INVITE.expired, target: recipe(3), createdBy: 2, expiresAt: '2026-01-31T12:00:00Z' },
    { token: MOCK_INVITE.usedUp, target: recipe(7), createdBy: 2, maxUses: 1, usedBy: [3] },
    { token: MOCK_INVITE.alreadyUsed, target: recipe(9), createdBy: 3, usedBy: [currentUser] },
    { token: MOCK_INVITE.category, target: category(8), createdBy: 3 },
    { token: MOCK_INVITE.categoryWithoutColor, target: category(6), createdBy: 3 },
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

  const isFor = (invite: StoredInvite, { kind, id }: ShareTarget) =>
    invite.target.kind === kind && invite.target.id === id
  const activeOf = (target: ShareTarget) => invites.filter((i) => isFor(i, target) && isActive(i))

  function create(target: ShareTarget, { role, expiresAt, maxUses }: ShareInviteInput): ShareInvite {
    // Written so that an unparseable date (NaN) fails, too.
    if (expiresAt !== null && !(Date.parse(expiresAt) > Date.now()))
      throw new ApiError('expiresAt must be in the future', 400, 'BAD_REQUEST', true)
    if (maxUses !== null && !(Number.isInteger(maxUses) && maxUses >= 1 && maxUses <= 100))
      throw new ApiError('maxUses must be a whole number from 1 to 100', 422, 'UNPROCESSABLE', true)
    if (activeOf(target).length >= MAX_INVITES)
      throw new ApiError('at most 20 active invite links', 409, 'CONFLICT', true)
    const id = Math.max(...invites.map((i) => i.id)) + 1
    const invite: StoredInvite = {
      id,
      token: `mock-einladung-${id}`,
      target,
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
    const invite = invites.find((i) => i.id === inviteId && isFor(i, target))
    if (!invite) throw notFound()
    invite.revoked = true
  }

  type Opened = { invite: StoredInvite } & ({ recipe: Recipe; category?: undefined } | { category: MockCategory })
  function open(token: string): Opened {
    const invite = invites.find((i) => i.token === token)
    if (!invite) throw notFound()
    const { kind, id } = invite.target
    const recipe = kind === 'recipe' ? data.recipes.find((r) => r.id === id) : undefined
    const category = kind === 'category' ? data.categories.find((c) => c.id === id) : undefined
    if (!recipe && !category) throw notFound()
    if (!isActive(invite)) throw new ApiError('invite expired or revoked', 410, 'LINK_GONE', true)
    return recipe ? { invite, recipe } : { invite, category: category! }
  }

  function preview(token: string): InvitePreview {
    const opened = open(token)
    const { invite } = opened
    const common = {
      kind: invite.target.kind,
      role: invite.role,
      inviter: { displayName: data.users.find((u) => u.id === invite.createdBy)?.name ?? '' },
      expiresAt: invite.expiresAt,
    }
    if (!opened.category) {
      const { name, mainImage } = opened.recipe
      const noColor = { color: null, colorLight: null, colorDark: null }
      return { ...common, title: name, image: mainImage, recipeCount: null, ...noColor }
    }
    const { name, color, colorLight, colorDark } = opened.category
    return {
      ...common,
      title: name,
      image: null,
      // Without those only the owner sees.
      recipeCount: countingRows(opened.category, data).filter((row) => row.role !== null).length,
      ...(token !== MOCK_INVITE.categoryWithoutColor && { color, colorLight, colorDark }),
    }
  }

  function accept(token: string): AcceptedInvite {
    const opened = open(token)
    const { invite } = opened
    const before = opened.category
      ? categoryRole(opened.category, data.groups, currentUser)
      : effectiveRole(opened.recipe, data, currentUser)
    if (before !== 'other' && RANK[before] >= RANK[invite.role])
      return { ...invite.target, role: before, changed: false }
    if (invite.usedBy.includes(currentUser)) throw new ApiError('invite already used', 409, 'INVITE_ALREADY_USED', true)
    if (invite.maxUses !== null && invite.usedBy.length >= invite.maxUses)
      throw new ApiError('invite used up', 410, 'INVITE_USED_UP', true)
    invite.usedBy.push(currentUser)
    if (opened.category) {
      const { members = [] } = opened.category
      const addedAt = members.find((m) => m.userId === currentUser)?.addedAt ?? new Date().toISOString()
      opened.category.members = [
        ...members.filter((m) => m.userId !== currentUser),
        { userId: currentUser, role: invite.role, addedAt },
      ]
    } else {
      const { recipe } = opened
      recipe.viewers = recipe.viewers.filter((id) => id !== currentUser)
      const list = invite.role === 'editor' ? 'editors' : 'viewers'
      recipe[list] = [...recipe[list], currentUser].sort((a, b) => a - b)
    }
    return { ...invite.target, role: invite.role, changed: true }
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
        requireLinkManager(target, data, currentUser)
        return activeOf(target).map(toWire)
      case 'invites.create':
        requireLinkManager(target, data, currentUser)
        return create(target, input)
      case 'invites.revoke':
        requireLinkManager(target, data, currentUser)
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
