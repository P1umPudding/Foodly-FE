// Who may do what with a mock recipe or category: ownership, direct and group shares (Backend #598/#599) and shared
// categories (Backend #870). The app itself reads the answer from `myRole`; only the mock, standing in for the server,
// has to work it out.
import { ApiError } from '../api/http'
import type { CategoryRole, Group, GroupId, Recipe, RecipeId, ShareTarget, UserCategory, UserId } from '../api/protocol'
import { groupMemberIds, roleOf, sharedWithGroup, type Role } from '../api/views'

// `recipes` and the shares as stored, for all people; `addedBy` holds only the recipes someone other than the owner
// added. `positions`: where a participant sorted the category, the owner's place is `order`.
export type MockCategory = Pick<
  UserCategory,
  'id' | 'user' | 'name' | 'recipes' | 'order' | 'color' | 'colorLight' | 'colorDark'
> & {
  members?: { userId: UserId; role: CategoryRole; addedAt: string }[]
  groups?: { groupId: GroupId; role: CategoryRole; addedAt: string }[]
  addedBy?: Record<RecipeId, UserId>
  positions?: Record<UserId, number>
}
export type AccessData = { recipes: Recipe[]; groups: Group[]; categories: MockCategory[] }

const RANK: Record<Role, number> = { other: 0, viewer: 1, editor: 2, owner: 3 }
const highest = (roles: Role[]): Role => roles.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'other')
const weaker = (a: CategoryRole, b: CategoryRole): CategoryRole =>
  a === 'viewer' || b === 'viewer' ? 'viewer' : 'editor'
// Through a category nobody becomes the owner of a recipe.
const passedOn = (role: Role): CategoryRole | null => (role === 'other' ? null : role === 'owner' ? 'editor' : role)

// Without the categories: only this role can be passed on through one, so access never travels through two of them.
export function baseRole(recipe: Recipe, groups: Group[], user: UserId): Role {
  const direct = roleOf(recipe, user)
  if (direct === 'owner' || direct === 'editor') return direct
  const mine = groups.filter((g) => groupMemberIds(g).includes(user)).map((g) => g.id)
  if (mine.some((id) => recipe.editorGroups?.includes(id))) return 'editor'
  return direct === 'viewer' || mine.some((id) => sharedWithGroup(recipe, id)) ? 'viewer' : 'other'
}

export function categoryRole(category: MockCategory, groups: Group[], user: UserId): Role {
  if (category.user === user) return 'owner'
  return highest([
    ...(category.members ?? []).filter((m) => m.userId === user).map((m) => m.role),
    ...(category.groups ?? [])
      .filter((s) => groups.some((g) => g.id === s.groupId && groupMemberIds(g).includes(user)))
      .map((s) => s.role),
  ])
}

export type CountingRow = { recipe: Recipe; addedBy: UserId; role: CategoryRole | null }

// The recipes that count, with the role the category can pass on: at most the one of the person who added the recipe.
// null: the owner added it but can't pass it on, so it is only in their own list.
export function countingRows(category: MockCategory, data: AccessData): CountingRow[] {
  return category.recipes.flatMap((id) => {
    const recipe = data.recipes.find((r) => r.id === id)
    if (!recipe) return []
    const addedBy = category.addedBy?.[id] ?? category.user
    const role = passedOn(baseRole(recipe, data.groups, addedBy))
    const counts =
      addedBy === category.user || (role !== null && categoryRole(category, data.groups, addedBy) !== 'other')
    return counts ? [{ recipe, addedBy, role }] : []
  })
}

const rowOf = (recipe: Recipe, category: MockCategory, data: AccessData) =>
  category.recipes.includes(recipe.id)
    ? countingRows(category, data).find((row) => row.recipe.id === recipe.id)
    : undefined

// The highest role over every way the user has access.
export function effectiveRole(recipe: Recipe, data: AccessData, user: UserId): Role {
  const throughCategories = data.categories.map((category): Role => {
    const row = rowOf(recipe, category, data)
    const mine = passedOn(categoryRole(category, data.groups, user))
    return row && row.role !== null && row.addedBy !== user && mine !== null ? weaker(row.role, mine) : 'other'
  })
  return highest([baseRole(recipe, data.groups, user), ...throughCategories])
}

// The highest role this category passes on for the recipe, to anyone.
export function sharedThrough(category: MockCategory, recipe: Recipe, data: AccessData): CategoryRole | null {
  const row = rowOf(recipe, category, data)
  if (!row || row.role === null) return null
  const receivers: CategoryRole[] = [
    ...(row.addedBy === category.user ? [] : ['editor' as const]),
    ...(category.members ?? []).filter((m) => m.userId !== row.addedBy).map((m) => m.role),
    ...(category.groups ?? []).map((g) => g.role),
  ]
  const best = passedOn(highest(receivers))
  return best && weaker(row.role, best)
}

export function categoryShareOf(recipe: Recipe, data: AccessData): CategoryRole | null {
  return passedOn(highest(data.categories.map((c) => sharedThrough(c, recipe, data) ?? 'other')))
}

// "The group's recipes" (`filters.group`): shared with the group, itself or through a category.
export function reachesGroup(recipe: Recipe, group: GroupId, data: AccessData): boolean {
  return (
    sharedWithGroup(recipe, group) ||
    data.categories.some(
      (c) => c.groups?.some((g) => g.groupId === group) && (rowOf(recipe, c, data)?.role ?? null) !== null,
    )
  )
}

// The group plan's rule: every current person of the group sees the recipe, in whatever way.
export function everyoneSees(recipe: Recipe, group: Group, data: AccessData): boolean {
  return groupMemberIds(group).every((id) => effectiveRole(recipe, data, id) !== 'other')
}

export function dropGroupShares(data: AccessData, group: GroupId): void {
  for (const recipe of data.recipes) {
    recipe.editorGroups = recipe.editorGroups?.filter((g) => g !== group)
    recipe.viewerGroups = recipe.viewerGroups?.filter((g) => g !== group)
  }
  for (const category of data.categories) category.groups = category.groups?.filter((g) => g.groupId !== group)
}

// Who manages the links of a recipe or category (Backend #868, #872), or why not.
export function requireLinkManager(target: ShareTarget, data: AccessData, user: UserId): void {
  const { kind, id } = target
  const recipe = kind === 'recipe' ? data.recipes.find((r) => r.id === id) : undefined
  const category = kind === 'category' ? data.categories.find((c) => c.id === id) : undefined
  const role = recipe ? effectiveRole(recipe, data, user) : category && categoryRole(category, data.groups, user)
  if (role === undefined || (category && role === 'other'))
    throw new ApiError(`${kind} not found`, 404, 'NOT_FOUND', true)
  if (role !== 'owner' && !(recipe && role === 'editor'))
    throw new ApiError('not allowed to manage links', 403, 'FORBIDDEN', true)
}
