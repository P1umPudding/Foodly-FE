// The admin routes of the mock backend (#603, like Backend #602). The mock's user 1 (Kolja) is the one admin. Extra
// people exist only here, so the admin lists have something to search and page through; the rest of the mock (people
// search, sharing) never sees them.
import { ApiError } from '../api/http'
import ingredientTexts from './data/adminIngredientTexts.json'
import ingredientUsage from './data/adminIngredientUsage.json'
import { ADMIN_PAGE_SIZE, type AdminPage } from '../api/admin'
import { groupMemberIds, sharedWithGroup } from '../api/views'
import { dropGroupShares, type AccessData } from './access'
import type {
  AdminGroup,
  AdminIngredientText,
  AdminIngredientUsage,
  AdminInvite,
  AdminInviteInput,
  AdminUser,
  AdminUserPatch,
  Group,
  User,
  UserId,
} from '../api/protocol'

type Data = AccessData & {
  users: User[]
  mealPlan: { groupId: number | null }[]
  mealSlots: { groupId: number | null }[]
}
type Account = { email: string; createdAt: string; disabledAt: string | null }

const ADMIN_EMAILS = new Set(['kolja@example.com'])
const EXTRA_PEOPLE = 24
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const unprocessable = (message: string) => new ApiError(message, 422, 'UNPROCESSABLE', true)
const notFound = (what: string) => new ApiError(`${what} not found`, 404, 'NOT_FOUND', true)
const conflict = (message: string) => new ApiError(message, 409, 'CONFLICT', true)

const emailOf = (user: User) => `${user.name.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@example.com`
const stamp = (day: number) => new Date(Date.UTC(2026, 9, 1 + day, 9)).toISOString().replace(/Z$/, '+00:00')

function trimmedName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length === 0 || [...trimmed].length > 60) throw unprocessable('name must be 1 to 60 characters')
  return trimmed
}

function page<T>(all: T[], pageNo: number): AdminPage<T> {
  const start = (pageNo - 1) * ADMIN_PAGE_SIZE
  const items = all.slice(start, start + ADMIN_PAGE_SIZE)
  return { items: structuredClone(items), cursor: start + ADMIN_PAGE_SIZE < all.length ? pageNo + 1 : null }
}

const matches = (q: string, ...fields: string[]) => {
  const needle = q.trim().toLowerCase()
  return needle === '' || fields.some((f) => f.toLowerCase().includes(needle))
}

export function createAdminMock(data: Data, currentUser: UserId) {
  const accounts = new Map<UserId, Account>()
  let invites: AdminInvite[] = []
  let seeded = false
  const extras: User[] = []
  const everyone = () => [...data.users, ...extras]

  const account = (id: UserId): Account => {
    let a = accounts.get(id)
    if (!a) {
      const user = everyone().find((u) => u.id === id)
      if (!user) throw notFound('User')
      a = { email: emailOf(user), createdAt: stamp(id % 60), disabledAt: null }
      accounts.set(id, a)
    }
    return a
  }

  const seed = () => {
    if (seeded) return
    seeded = true
    const first = Math.max(...data.users.map((u) => u.id)) + 1
    for (let i = 0; i < EXTRA_PEOPLE; i++)
      extras.push({ id: first + i, name: `Testperson ${i + 1}`, profilePicture: null })
    invites = [
      { code: 'K7M2QX9PLA', note: 'Familie', createdAt: stamp(2), usedBy: 2, usedAt: stamp(3) },
      { code: 'R4TW8ZB2NE', note: 'Laufgruppe', createdAt: stamp(5), usedBy: null, usedAt: null },
      { code: 'H9CJ3VD6UM', note: null, createdAt: stamp(9), usedBy: null, usedAt: null },
    ]
  }

  const isAdmin = (id: UserId) => ADMIN_EMAILS.has(account(id).email.toLowerCase())

  const adminUser = (user: User): AdminUser => {
    const a = account(user.id)
    return {
      id: user.id,
      name: user.name,
      email: a.email,
      createdAt: a.createdAt,
      disabledAt: a.disabledAt,
      recipeCount: data.recipes.filter((r) => r.owner === user.id).length,
      groupCount: data.groups.filter((g) => groupMemberIds(g).includes(user.id)).length,
      isAdmin: isAdmin(user.id),
    }
  }

  const adminGroup = (group: Group): AdminGroup => ({
    id: group.id,
    name: group.name,
    ownerId: group.owner,
    memberIds: [...group.members],
    recipeCount: data.recipes.filter((r) => sharedWithGroup(r, group.id)).length,
  })

  const findUser = (id: UserId) => {
    const user = everyone().find((u) => u.id === id)
    if (!user) throw notFound('User')
    return user
  }
  const findGroup = (id: number) => {
    const group = data.groups.find((g) => g.id === id)
    if (!group) throw notFound('Group')
    return group
  }

  const handle = (type: string, payload: Record<string, unknown> | undefined): unknown => {
    seed()
    const p = payload ?? {}
    switch (type) {
      case 'admin.users.list': {
        const all = everyone()
          .map(adminUser)
          .filter((u) => matches(p.q as string, u.name, u.email))
        return page(
          all.sort((a, b) => a.id - b.id),
          p.page as number,
        )
      }
      case 'admin.users.update': {
        const user = findUser(p.id as UserId)
        const patch = p.patch as AdminUserPatch
        const name = patch.name === undefined ? user.name : trimmedName(patch.name)
        let email = account(user.id).email
        if (patch.email !== undefined) {
          email = patch.email.trim()
          if (!EMAIL.test(email) || email.length > 254) throw unprocessable('email is invalid')
          const taken = everyone().some(
            (u) => u.id !== user.id && account(u.id).email.toLowerCase() === email.toLowerCase(),
          )
          if (taken) throw conflict('email is already in use')
        }
        user.name = name
        account(user.id).email = email
        return adminUser(user)
      }
      case 'admin.users.resetPassword':
        findUser(p.id as UserId)
        return {
          temporaryPassword: Array.from(
            { length: 20 },
            () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 31)],
          ).join(''),
        }
      case 'admin.users.disable': {
        const user = findUser(p.id as UserId)
        if (user.id === currentUser) throw unprocessable('admins cannot disable themselves')
        const a = account(user.id)
        a.disabledAt ??= new Date().toISOString().replace(/Z$/, '+00:00')
        return adminUser(user)
      }
      case 'admin.users.enable': {
        const user = findUser(p.id as UserId)
        account(user.id).disabledAt = null
        return adminUser(user)
      }
      case 'admin.groups.list': {
        const all = data.groups.filter((g) => matches(p.q as string, g.name))
        return page(
          all.sort((a, b) => a.name.localeCompare(b.name, 'de') || a.id - b.id).map(adminGroup),
          p.page as number,
        )
      }
      case 'admin.groups.rename': {
        const group = findGroup(p.id as number)
        group.name = trimmedName(p.name as string)
        return adminGroup(group)
      }
      case 'admin.groups.members': {
        const group = findGroup(p.id as number)
        const ids = [...new Set(p.userIds as UserId[])]
        if (ids.length > 50) throw unprocessable('members accepts at most 50 entries')
        if (ids.includes(group.owner)) throw unprocessable('members must not contain the owner')
        if (!ids.every((id) => data.users.some((u) => u.id === id)))
          throw unprocessable('members contains unknown users')
        group.members = ids.sort((a, b) => a - b)
        return adminGroup(group)
      }
      case 'admin.groups.owner': {
        const group = findGroup(p.id as number)
        const next = p.userId as UserId
        if (!group.members.includes(next)) throw unprocessable('the new owner must be a member')
        group.members = [...group.members.filter((m) => m !== next), group.owner].sort((a, b) => a - b)
        group.owner = next
        return adminGroup(group)
      }
      case 'admin.groups.delete': {
        const group = findGroup(p.id as number)
        data.groups.splice(data.groups.indexOf(group), 1)
        // Like groups.delete: the group's plan and recipe shares go with it.
        dropGroupShares(data, group.id)
        data.mealPlan = data.mealPlan.filter((e) => e.groupId !== group.id)
        data.mealSlots = data.mealSlots.filter((s) => s.groupId !== group.id)
        return undefined
      }
      case 'admin.invites.list':
        return structuredClone(invites)
      case 'admin.invites.create': {
        const { count, note } = p.input as AdminInviteInput
        if (!Number.isInteger(count) || count < 1 || count > 20) throw unprocessable('count must be 1 to 20')
        if (note !== undefined && [...note].length > 200) throw unprocessable('note is too long')
        const created = Array.from({ length: count }, () => ({
          code: Array.from(
            { length: 10 },
            () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)],
          ).join(''),
          note: note?.trim() || null,
          createdAt: new Date().toISOString().replace(/Z$/, '+00:00'),
          usedBy: null,
          usedAt: null,
        }))
        invites.push(...created)
        return structuredClone(created)
      }
      case 'admin.invites.delete': {
        const code = (p.code as string).toUpperCase()
        const invite = invites.find((i) => i.code === code)
        if (!invite) throw notFound('Invite')
        if (invite.usedAt !== null) throw conflict('invite code is already used')
        invites = invites.filter((i) => i !== invite)
        return undefined
      }
      case 'admin.ingredients.texts':
        return structuredClone(ingredientTexts as AdminIngredientText[])
      case 'admin.ingredients.usage':
        return structuredClone(ingredientUsage as AdminIngredientUsage[])
      default:
        throw new Error(`unknown admin request ${type}`)
    }
  }

  return { handle, isAdmin }
}
