// The mock's categories, own and shared (#877), with the rules of Backend #870/#871.
import type {
  CategoryInput,
  CategoryMembers,
  CategoryRole,
  GroupId,
  RecipeCategoryAccess,
  RecipeId,
  UserCategory,
  UserCategoryId,
  User,
  UserId,
} from '../api/protocol'
import { ApiError } from '../api/http'
import { groupMemberIds, type Role } from '../api/views'
import {
  baseRole,
  categoryRole,
  countingRows,
  effectiveRole,
  sharedThrough,
  type AccessData,
  type MockCategory,
} from './access'

export const MAX_CATEGORY_SHARES = 100
export const MAX_CATEGORY_RECIPES = 500

const unprocessable = (message: string) => new ApiError(message, 422, 'UNPROCESSABLE', true)
const notFound = () => new ApiError('Category not found', 404, 'NOT_FOUND', true)
const forbidden = () => new ApiError('Access denied', 403, 'FORBIDDEN', true)

// Same rules as the backend (422 there), English like its messages.
function assertCategoryInput(input: CategoryInput): void {
  if (!input.name.trim()) throw new Error('Name must not be empty')
  if (!input.color) throw new Error('Color must not be empty')
}

export function createCategoriesMock(
  data: AccessData & { users: User[] },
  me: UserId,
  nextId: () => number,
  hasPublicLink: (id: UserCategoryId) => boolean,
) {
  const roleOn = (category: MockCategory): Role => categoryRole(category, data.groups, me)

  function findCategory(id: UserCategoryId | undefined): MockCategory {
    const category = data.categories.find((c) => c.id === id)
    if (!category || roleOn(category) === 'other') throw notFound()
    return category
  }

  function ownCategory(id: UserCategoryId | undefined): MockCategory {
    const category = findCategory(id)
    if (category.user !== me) throw forbidden()
    return category
  }

  const positionOf = (category: MockCategory): number | undefined =>
    category.user === me ? (category.order ?? 0) : category.positions?.[me]
  // A new category and a shared one not sorted yet go to the end.
  const nextPosition = () =>
    Math.max(-1, ...data.categories.filter((c) => roleOn(c) !== 'other').map((c) => positionOf(c) ?? -1)) + 1

  function toWire(category: MockCategory): UserCategory {
    const myRole = roleOn(category)
    if (myRole === 'other') throw notFound()
    const rows = countingRows(category, data).filter((row) => row.role !== null || myRole === 'owner')
    const ids = (some: typeof rows) => some.map((row) => row.recipe.id)
    return {
      id: category.id,
      user: category.user,
      name: category.name,
      recipes: ids(rows),
      order: positionOf(category) ?? nextPosition(),
      color: category.color,
      colorLight: category.colorLight,
      colorDark: category.colorDark,
      myRole,
      shared: Boolean(category.members?.length || category.groups?.length),
      myRecipes: ids(rows.filter((row) => row.addedBy === me)),
      privateRecipes: ids(rows.filter((row) => row.role === null)),
      hasPublicLink: hasPublicLink(category.id),
    }
  }

  function list(include?: 'shared'): UserCategory[] {
    return data.categories
      .filter((c) => (include === 'shared' ? roleOn(c) !== 'other' : c.user === me))
      .map(toWire)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id - b.id)
  }

  function create(input: CategoryInput): UserCategory {
    assertCategoryInput(input)
    const created: MockCategory = {
      id: nextId(),
      user: me,
      name: input.name,
      recipes: [],
      order: nextPosition(),
      color: input.color,
      colorLight: input.colorLight,
      colorDark: input.colorDark,
    }
    data.categories.push(created)
    return toWire(created)
  }

  function update(id: UserCategoryId, input: CategoryInput): UserCategory {
    const category = ownCategory(id)
    assertCategoryInput(input)
    const { name, color, colorLight, colorDark } = input
    Object.assign(category, { name, color, colorLight, colorDark })
    return toWire(category)
  }

  // Never removes what others added: the list may come from an app that doesn't know it yet.
  function setRecipes(id: UserCategoryId, recipeIds: RecipeId[]): UserCategory {
    const category = ownCategory(id)
    const unknown = recipeIds.find((recipeId) => !data.recipes.some((r) => r.id === recipeId))
    if (unknown !== undefined) throw new Error(`recipe ${unknown} not found`)
    if (new Set(recipeIds).size < recipeIds.length) throw unprocessable('recipeIds contains an id twice')
    const canRead = (recipeId: RecipeId) =>
      data.recipes.some((r) => r.id === recipeId && effectiveRole(r, data, me) !== 'other')
    if (!recipeIds.every((r) => category.recipes.includes(r) || canRead(r)))
      throw unprocessable('recipeIds contains recipes you cannot see')

    const counting = new Set(countingRows(category, data).map((row) => row.recipe.id))
    const addedBy = { ...category.addedBy }
    for (const recipeId of recipeIds) if (!counting.has(recipeId) && canRead(recipeId)) delete addedBy[recipeId]
    const others = category.recipes.filter((r) => (addedBy[r] ?? me) !== me && !recipeIds.includes(r))
    category.recipes = [...recipeIds, ...others]
    category.addedBy = addedBy
    return toWire(category)
  }

  function addRecipe(id: UserCategoryId, recipeId: RecipeId): UserCategory {
    const category = findCategory(id)
    const role = roleOn(category)
    if (role === 'viewer') throw forbidden()
    const rows = countingRows(category, data)
    const row = rows.find((r) => r.recipe.id === recipeId)
    // An editor doesn't see what only the owner sees, so for them it isn't in yet.
    if (row && (role === 'owner' || row.role !== null)) return toWire(category)
    const recipe = data.recipes.find((r) => r.id === recipeId)
    if (role === 'owner') {
      if (!recipe || effectiveRole(recipe, data, me) === 'other')
        throw unprocessable('One or more recipes not accessible')
    } else if (!recipe || baseRole(recipe, data.groups, me) === 'other')
      throw new ApiError('Only a recipe that is yours or shared with you', 422, 'RECIPE_NOT_SHAREABLE', true)
    if (!row && rows.length >= MAX_CATEGORY_RECIPES) throw unprocessable('a category holds at most 500 recipes')
    if (!row) category.recipes = [...category.recipes.filter((r) => r !== recipeId), recipeId]
    category.addedBy = { ...category.addedBy, [recipeId]: me }
    return toWire(category)
  }

  function removeRecipe(id: UserCategoryId, recipeId: RecipeId): void {
    const category = findCategory(id)
    const role = roleOn(category)
    if (role === 'viewer') throw forbidden()
    if (role !== 'owner' && category.addedBy?.[recipeId] !== me) {
      const seen = countingRows(category, data).some((r) => r.recipe.id === recipeId && r.role !== null)
      if (seen) throw forbidden()
      return
    }
    category.recipes = category.recipes.filter((r) => r !== recipeId)
  }

  function reorder(ids: UserCategoryId[]): void {
    if (ids.length > 100) throw unprocessable('categoryIds accepts at most 100 entries')
    // Check every id first, so a bad one changes nothing.
    ids.map(findCategory).forEach((category, index) => {
      if (category.user === me) category.order = index
      else category.positions = { ...category.positions, [me]: index }
    })
  }

  const membersOf = (category: MockCategory): CategoryMembers => ({
    owner: category.user,
    members: [...(category.members ?? [])].sort((a, b) => a.userId - b.userId),
    groups: (category.groups ?? [])
      .map((share) => ({ ...share, name: data.groups.find((g) => g.id === share.groupId)?.name ?? '' }))
      .sort((a, b) => a.groupId - b.groupId),
  })

  function setMember(id: UserCategoryId, userId: UserId, role: CategoryRole): CategoryMembers {
    const category = ownCategory(id)
    const members = category.members ?? []
    const current = members.find((m) => m.userId === userId)
    if (userId === me) throw unprocessable('the owner cannot be a member')
    if (!data.users.some((u) => u.id === userId)) throw unprocessable('unknown user')
    if (!current && members.length >= MAX_CATEGORY_SHARES) throw unprocessable('at most 100 people')
    const share = { userId, role, addedAt: current?.addedAt ?? new Date().toISOString() }
    category.members = [...members.filter((m) => m !== current), share]
    return membersOf(category)
  }

  function setGroup(id: UserCategoryId, groupId: GroupId, role: CategoryRole): CategoryMembers {
    const category = ownCategory(id)
    const groups = category.groups ?? []
    const current = groups.find((g) => g.groupId === groupId)
    // A group the owner left may be sent again as it is, but not change its role.
    if (current?.role === role) return membersOf(category)
    if (!data.groups.some((g) => g.id === groupId && groupMemberIds(g).includes(me)))
      throw unprocessable('the group does not exist or is not visible')
    if (!current && groups.length >= MAX_CATEGORY_SHARES) throw unprocessable('at most 100 groups')
    const share = { groupId, role, addedAt: current?.addedAt ?? new Date().toISOString() }
    category.groups = [...groups.filter((g) => g !== current), share]
    return membersOf(category)
  }

  function leave(id: UserCategoryId): void {
    const category = findCategory(id)
    if (category.user === me) throw new ApiError('Owner cannot leave', 409, 'CONFLICT', true)
    if (!category.members?.some((m) => m.userId === me))
      throw new ApiError('Access comes from a group', 409, 'ACCESS_VIA_GROUP', true)
    category.members = category.members.filter((m) => m.userId !== me)
  }

  function transferOwner(id: UserCategoryId, userId: UserId): UserCategory {
    const category = ownCategory(id)
    if (!category.members?.some((m) => m.userId === userId && m.role === 'editor'))
      throw unprocessable('userId must be a direct editor of the category')
    const addedBy = Object.fromEntries(category.recipes.map((r) => [r, category.addedBy?.[r] ?? me]))
    Object.assign(category, {
      user: userId,
      members: [
        ...category.members.filter((m) => m.userId !== userId),
        { userId: me, role: 'editor', addedAt: new Date().toISOString() },
      ],
      addedBy,
      order: category.positions?.[userId] ?? category.order,
      positions: { ...category.positions, [me]: category.order ?? 0 },
    } satisfies Partial<MockCategory>)
    return toWire(category)
  }

  // GET /recipes/:id/access: who passes the recipe on, never the category's name.
  function recipeAccess(id: RecipeId): RecipeCategoryAccess[] {
    const recipe = data.recipes.find((r) => r.id === id)
    if (!recipe) throw new ApiError('Recipe not found', 404, 'NOT_FOUND', true)
    const role = effectiveRole(recipe, data, me)
    if (role !== 'owner' && role !== 'editor') throw forbidden()
    return data.categories.flatMap((category) => {
      const passed = sharedThrough(category, recipe, data)
      if (passed === null) return []
      const people = new Set([
        category.user,
        ...(category.members ?? []).map((m) => m.userId),
        ...data.groups.filter((g) => category.groups?.some((s) => s.groupId === g.id)).flatMap(groupMemberIds),
      ])
      const addedBy = category.addedBy?.[id] ?? category.user
      return [{ ownerId: category.user, addedBy, role: passed, personCount: people.size }]
    })
  }

  function handle(type: string, payload: unknown): unknown {
    const { id, input, include, recipeId, recipeIds, categoryIds, userId, groupId, role } = (payload ?? {}) as {
      id: UserCategoryId
      input: CategoryInput
      include?: 'shared'
      recipeId: RecipeId
      recipeIds: RecipeId[]
      categoryIds: UserCategoryId[]
      userId: UserId
      groupId: GroupId
      role: CategoryRole
    }
    switch (type) {
      case 'categories.list':
        return list(include)
      case 'categories.create':
        return create(input)
      case 'categories.update':
        return update(id, input)
      case 'categories.delete':
        data.categories.splice(data.categories.indexOf(ownCategory(id)), 1)
        return undefined
      case 'categories.setRecipes':
        return setRecipes(id, recipeIds)
      case 'categories.addRecipe':
        return addRecipe(id, recipeId)
      case 'categories.removeRecipe':
        return removeRecipe(id, recipeId)
      case 'categories.reorder':
        return reorder(categoryIds)
      case 'categories.members':
        return membersOf(findCategory(id))
      case 'categories.setMember':
        return setMember(id, userId, role)
      case 'categories.setGroup':
        return setGroup(id, groupId, role)
      case 'categories.removeMember': {
        const category = ownCategory(id)
        category.members = category.members?.filter((m) => m.userId !== userId)
        return undefined
      }
      case 'categories.removeGroup': {
        const category = ownCategory(id)
        category.groups = category.groups?.filter((g) => g.groupId !== groupId)
        return undefined
      }
      case 'categories.leave':
        return leave(id)
      case 'categories.transferOwner':
        return transferOwner(id, userId)
      default:
        throw new Error(`[mock] no handler for message type "${type}"`)
    }
  }

  return { handle, list, recipeAccess }
}
