// In-browser mock backend for VITE_MOCK=1. bootstrap() lazy-loads it (own chunk) and
// every request is routed here.

import type {
  CategoryInput,
  CreateRecipe,
  CreateRecipeIngredient,
  Group,
  GroupId,
  GroupInput,
  ImageId,
  Ingredient,
  IngredientId,
  IngredientRef,
  MealPlanCopyInput,
  MealPlanEntry,
  MealPlanEntryInput,
  MealPlanEntryPatch,
  MealPlanRange,
  Recipe,
  GroupSharesInput,
  RecipeId,
  RecipeSyncState,
  RecognizedRecipe,
  Tag,
  TagId,
  User,
  UserCategory,
  UserCategoryId,
  UserId,
} from '../api/protocol'
import { applyQuery, PAGE_SIZE } from '../list/query'
import { ApiError } from '../api/http'
import { assertRating, membersOf, roleOf, sharedWithGroup } from '../api/views'
import { dropGroupShares, effectiveRole, everyoneSees } from './access'
import {
  TAG_MAX_LENGTH,
  canonicalTagName,
  findTag,
  hasTagSymbol,
  normalizeTagName,
  parseTagId,
  tagKey,
  tagLength,
} from '../api/tags'
import { MY_NOTE_MAX } from '../api/myNotes'
import { COMMENT_MAX, newCommentId, type RecipeComment } from '../api/comments'
import { SEED_COMMENTS } from './comments'
import { imageRef, withImageRefs } from './images'
import { createAdminMock } from './admin'
import { createInvitesMock } from './invites'
import { createPublicLinksMock } from './publicLinks'
import { createShoppingMock, type MockShoppingList } from './shopping'
import { unitsOf } from '../glossary/units'
import type { PaginatedRecipes, RecipeSearchQuery } from '../api/protocol'
import { copiedItems, entryNotFound, inRange, newItem, patchedItem } from '../api/mealPlan'
import { addDays, localISODate } from '../planner/dates'

import recipes from './data/recipes.json'
import users from './data/users.json'
import tags from './data/tags.json'
import ingredients from './data/ingredients.json'
import categories from './data/categories.json'
import groups from './data/groups.json'
import mealPlan from './data/mealPlan.json'
import shoppingLists from './data/shoppingLists.json'

type RawRecipe = Omit<Recipe, 'mainImage' | 'images'> & { mainImage: ImageId | null; images: ImageId[] }
// The wire's `recipe` is built on every read, so a recipe that is renamed or no longer visible shows that.
type MockPlanEntry = Omit<MealPlanEntry, 'recipe'> & { recipeId: RecipeId | null }
type RawPlanEntry = Omit<MockPlanEntry, 'date'> & { dayOffset: number }

// Plan days are offsets from today, so mock and preview always show something this week.
function planFromToday(raw: RawPlanEntry[], today = new Date()): MockPlanEntry[] {
  return raw.map(({ dayOffset, ...entry }) => ({ ...entry, date: localISODate(addDays(today, dayOffset)) }))
}

export const mockData = {
  recipes: (recipes as RawRecipe[]).map((r): Recipe => ({ ...r, ...withImageRefs(r) })),
  users: users as User[],
  tags: tags as Tag[],
  // JSON infers `category` as string, not the union.
  ingredients: ingredients as unknown as Ingredient[],
  categories: categories as UserCategory[],
  groups: groups as Group[],
  mealPlan: planFromToday(mealPlan as RawPlanEntry[]),
  shoppingLists: shoppingLists as MockShoppingList[],
}

export const CURRENT_USER_ID = 1
const adminMock = createAdminMock(mockData, CURRENT_USER_ID)
const shoppingMock = createShoppingMock(mockData, CURRENT_USER_ID)
const publicLinksMock = createPublicLinksMock(mockData, CURRENT_USER_ID)
const invitesMock = createInvitesMock(mockData, CURRENT_USER_ID)
// The one invite code the mock rejects (INVITE_INVALID). Mock mode is always signed in, so the register page
// never shows it there; it serves tests of the mock contract.
export const INVALID_INVITE_CODE = 'UNGUELTIG'
// The current password the mock rejects for „Passwort ändern“ (#579), like the backend's 403 PASSWORD_INVALID.
export const WRONG_PASSWORD = 'falsch'

// Latency so loading states are actually visible in dev.
const delay = (ms = 250) => new Promise((r) => setTimeout(r, ms))

let nextId = 10_000

// The current user's notes and every recipe's comments, in memory like the other mock data (gone after a reload).
// Comments are seeded the first time a recipe's are read.
const mockNotes = new Map<RecipeId, string>()
const mockComments = new Map<RecipeId, RecipeComment[]>()

const myRoleOn = (recipe: Recipe) => effectiveRole(recipe, mockData.groups, CURRENT_USER_ID)
const isVisible = (recipe: Recipe) => myRoleOn(recipe) !== 'other'

function readableRecipe(id: RecipeId): Recipe {
  const recipe = mockData.recipes.find((r) => r.id === id)
  if (!recipe) throw new Error(`recipe ${id} not found`)
  if (!isVisible(recipe)) throw new ApiError('Access denied', 403, 'FORBIDDEN', true)
  return recipe
}

// `myRole` depends on the groups, so it is worked out on every read and never stored.
function toWire(recipe: Recipe): Recipe {
  const role = myRoleOn(recipe)
  return { ...recipe, ...membersOf(recipe), ...(role !== 'other' && { myRole: role }) }
}

// Who may change the share lists (Backend #599): owner and editors freely, a viewer only adds viewers.
function sharableRecipe(id: number | undefined): { recipe: Recipe; onlyAdding: boolean } {
  const recipe = mockData.recipes.find((r) => r.id === id)
  if (!recipe) throw new ApiError('Recipe not found', 404, 'NOT_FOUND', true)
  if (!isVisible(recipe)) throw new ApiError('Access denied', 403, 'FORBIDDEN', true)
  return { recipe, onlyAdding: myRoleOn(recipe) === 'viewer' }
}

const sortedIds = (ids: number[]) => [...new Set(ids)].sort((a, b) => a - b)
const includesAll = (ids: number[], wanted: number[]) => wanted.every((id) => ids.includes(id))
const sameIds = (a: number[], b: number[]) => includesAll(a, b) && includesAll(b, a)

// A recipe the user no longer sees also leaves their categories.
function dropFromCategoriesIfHidden(recipe: Recipe): void {
  if (isVisible(recipe)) return
  for (const category of mockData.categories) category.recipes = category.recipes.filter((r) => r !== recipe.id)
}

function commentsOf(id: RecipeId): RecipeComment[] {
  readableRecipe(id)
  let list = mockComments.get(id)
  if (!list) {
    list = (SEED_COMMENTS[id] ?? []).map((c, i) => ({ ...c, id: `seed-${id}-${i}` }))
    mockComments.set(id, list)
  }
  return list
}

// Stands in for the backend's triggers (#624): a recipe whose visible content differs from the last look gets a new
// `syncVersion`, however it was changed, so no handler (and no test that edits mockData) can forget it. Role and access
// date are per user and don't count.
const seenRecipes = new Map<RecipeId, { version: number; content: string }>()

function stampRecipes(): void {
  for (const recipe of mockData.recipes) {
    const content = JSON.stringify({ ...recipe, syncVersion: 0, myAccessSince: null })
    const seen = seenRecipes.get(recipe.id)
    const version = seen === undefined ? 1 : seen.content === content ? seen.version : seen.version + 1
    if (version !== seen?.version) seenRecipes.set(recipe.id, { version, content })
    recipe.syncVersion = version
  }
}

// A write's answer carries the version the write gave it.
function savedToWire(recipe: Recipe): Recipe {
  stampRecipes()
  return toWire(recipe)
}

// The backend's timestamp shape (`+00:00`, not `Z`), because the mock sorts 'accessSince' by comparing strings
// ('updatedAt' compares parsed times, see src/list/query.ts).
// Milliseconds stay so two recipes created within a second don't tie. Mixed with the seconds-only fixtures the
// order still holds ('+' < '.'); only the same instant written both ways would compare unequal.
function nowIso(): string {
  return new Date().toISOString().replace(/Z$/, '+00:00')
}

type Stamps = Pick<Recipe, 'createdAt' | 'updatedAt' | 'myAccessSince'>

function freshStamps(): Stamps {
  const now = nowIso()
  return { createdAt: now, updatedAt: now, myAccessSince: now }
}

// Mirrors the backend's expansion of a CreateRecipe into a Recipe: fresh ids
// everywhere (the real PUT deletes and re-inserts nested rows, so ids are not
// stable across an update) and IngredientRefs resolved from the catalog.
// Reads carry the expanded reference only (id + name), as the backend sends it.
function ingredientRef(id: IngredientId | null): IngredientRef | null {
  const entry = id === null ? undefined : mockData.ingredients.find((i) => i.id === id)
  return entry ? { id: entry.id, name: entry.name } : null
}

// As the backend (#607): an alias of the line's ingredient, kept in the catalog's spelling; its name or plural is null.
function storedDisplayName({ ingredient, displayName }: CreateRecipeIngredient): string | null {
  if (!displayName?.trim()) return null
  const entry = mockData.ingredients.find((i) => i.id === ingredient)
  const same = (form: string | null | undefined) => form?.toLowerCase() === displayName.trim().toLowerCase()
  if (entry && (same(entry.name) || same(entry.plural))) return null
  const alias = entry?.aliases?.find(same)
  if (!alias) throw new ApiError('displayName is not an alias of the ingredient', 422, 'INVALID_DISPLAY_NAME', true)
  return alias
}

function expand(input: CreateRecipe, id: RecipeId, owner: number, stamps: Stamps): Recipe {
  return {
    id,
    owner,
    editors: [],
    viewers: [],
    editorGroups: [],
    viewerGroups: [],
    ...stamps,
    rating: [],
    name: input.name,
    tags: input.tags,
    source: input.source,
    time: input.time,
    workMinutes: input.workMinutes,
    overallMinutes: input.overallMinutes,
    sizeNumber: input.sizeNumber,
    sizeText: input.sizeText,
    sizeNote: input.sizeNote ?? null,
    notes: input.notes,
    ...withImageRefs(input),
    ...(input.nutrition !== undefined && { nutrition: input.nutrition }),
    sections: input.sections.map((section) => ({
      id: nextId++,
      name: section.name,
      steps: section.steps,
      ingredients: section.ingredients.map((line) => ({
        id: nextId++,
        ingredient: ingredientRef(line.ingredient),
        text: line.text,
        amount: line.amount,
        amountPrefix: line.amountPrefix,
        unit: line.unit,
        displayName: storedDisplayName(line),
      })),
    })),
  }
}

// Same rules as the backend (422 there), English like its messages.
function assertCategoryInput(input: CategoryInput): void {
  if (!input.name.trim()) throw new Error('Name must not be empty')
  if (!input.color) throw new Error('Color must not be empty')
}

function findCategory(id: UserCategoryId | undefined): UserCategory {
  const category = mockData.categories.find((c) => c.id === id)
  if (!category) throw new Error('Category not found')
  return category
}

// Same rules as the backend (422 there): name trimmed, 1–60 characters; members known, without the owner, max. 50.
// Group and profile names alike: trimmed, 1–60 characters.
function checkedName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length === 0 || [...trimmed].length > 60)
    throw new ApiError('name must be 1 to 60 characters', 422, 'UNPROCESSABLE', true)
  return trimmed
}

// A new object, so a `me` handed out earlier doesn't change underneath its holder.
function replaceMe(change: Partial<User>): User {
  const index = mockData.users.findIndex((u) => u.id === CURRENT_USER_ID)
  const me = { ...mockData.users[index], ...change }
  mockData.users[index] = me
  return structuredClone(me)
}

function groupMembers(members: UserId[], owner: UserId): UserId[] {
  const ids = [...new Set(members)]
  if (ids.length > 50) throw new ApiError('members accepts at most 50 entries', 422, 'UNPROCESSABLE', true)
  if (ids.includes(owner)) throw new ApiError('members must not contain the owner', 422, 'UNPROCESSABLE', true)
  if (!ids.every((u) => mockData.users.some((user) => user.id === u)))
    throw new ApiError('members contains unknown users', 422, 'UNPROCESSABLE', true)
  return ids.sort((a, b) => a - b)
}

// 404 for strangers, 403 for members: only the owner changes a group.
function ownGroup(id: number | undefined): Group {
  const group = mockData.groups.find((g) => g.id === id && isMyGroup(g))
  if (!group) throw new ApiError('Group not found', 404, 'NOT_FOUND', true)
  if (group.owner !== CURRENT_USER_ID) throw new ApiError('Access denied', 403, 'FORBIDDEN', true)
  return group
}

function isMyGroup(group: Group): boolean {
  return group.owner === CURRENT_USER_ID || group.members.includes(CURRENT_USER_ID)
}

// Free tags, as the backend since v0.3.0 (#567): each entry is normalised and matched case-insensitively (the existing
// spelling wins, spellings of one tag collapse), an unknown one is created in its canonical spelling (#714). Empty, or
// new and over 40 characters: 422.
// Checked before anything is created, so a rejected save leaves the catalog alone.
function storeTags(entries: TagId[]): TagId[] {
  const out: TagId[] = []
  const created: Tag[] = []
  for (const entry of entries) {
    const name = normalizeTagName(entry)
    if (name === '') throw new ApiError('tag must not be empty', 422, 'UNPROCESSABLE', true)
    const tag = findTag(mockData.tags, entry) ?? findTag(created, name)
    if (!tag && tagLength(name) > TAG_MAX_LENGTH)
      throw new ApiError(`tag must be at most ${TAG_MAX_LENGTH} characters`, 422, 'UNPROCESSABLE', true)
    // A new variant needs a valid ref (#695); the operator's icons from before (`svg:`) exist but can't be created.
    const icon = parseTagId(entry.trim()).icon
    if (!tag && (entry.includes('~') ? !icon || icon.startsWith('svg:') : false))
      throw new ApiError('tag icon must be lucide, tabler or fluent', 422, 'UNPROCESSABLE', true)
    const id = tag?.id ?? canonicalTagName(name)
    if (!tag) created.push({ id, svg: null })
    if (!out.includes(id)) out.push(id)
  }
  mockData.tags.push(...created)
  return out
}

// Uses on other people's private recipes, which the mock doesn't hold (its recipes are all visible to the user):
// the backend finds such a tag in the search but leaves it out of the list (#694).
const HIDDEN_TAG_USES: Record<TagId, number> = { Pastagericht: 3 }
// More uses on private recipes, for the numbers only: unlike the above they never drop a tag from the list. Vegan and
// its 🌱 variant show the variants' numbers apart in the suggestions (#771): „Vegan · 12“, „🌱 Vegan · 42“.
const MORE_TAG_USES: Record<TagId, number> = { Vegan: 8, 'Vegan~fluent:1f331': 41 }

// The numbers are global, like the backend's since #694: `recipeCount` counts every recipe with the tag, `ownCount` the
// user's own among them.
function withCounts(tag: Tag): Tag {
  const using = mockData.recipes.filter((r) => r.tags.includes(tag.id))
  // Like the backend since #763: the name and the symbol ref split out (`svg:` variants keep their `svg`).
  const { name, icon } = parseTagId(tag.id)
  return {
    ...tag,
    name,
    icon,
    recipeCount: using.length + (HIDDEN_TAG_USES[tag.id] ?? 0) + (MORE_TAG_USES[tag.id] ?? 0),
    ownCount: using.filter((r) => r.owner === CURRENT_USER_ID).length,
  }
}

// GET /tags: the curated tags and those on recipes the user can see, not those only on other people's private recipes
// (#694); `usage` sorts own use first, then all use, then the name. Unlike the backend, unused tags without an icon stay
// listed: the seed recipes name some only as text tokens ({Portionen}, {Backzeit}), which the editor's chips would
// otherwise call unknown.
function listTags(sort: 'name' | 'usage'): Tag[] {
  const listed = mockData.tags
    .filter((tag) => !(tag.id in HIDDEN_TAG_USES) || mockData.recipes.some((r) => r.tags.includes(tag.id)))
    .map(withCounts)
  const byName = (a: Tag, b: Tag) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  return listed.sort(
    sort === 'usage'
      ? (a, b) => (b.ownCount ?? 0) - (a.ownCount ?? 0) || (b.recipeCount ?? 0) - (a.recipeCount ?? 0) || byName(a, b)
      : byName,
  )
}

// GET /tags?q=&limit= (#694): all tags of all users, visible or not, that are curated or in use, matched on the name
// only, never on a variant's symbol ref (#765), so every variant of a name comes. Names starting with `q` first, then those containing it; within each by `recipeCount` desc, then the name. `limit` 1–50, otherwise 422.
function searchTags(q: string, limit = 10): Tag[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50)
    throw new ApiError('limit must be between 1 and 50', 422, 'UNPROCESSABLE', true)
  const key = tagKey(q)
  if (key === '') return listTags('name')
  const nameKey = (tag: Tag) => tagKey(parseTagId(tag.id).name)
  const rank = (tag: Tag) => (nameKey(tag).startsWith(key) ? 0 : 1)
  return mockData.tags
    .map(withCounts)
    .filter((tag) => (hasTagSymbol(tag) || (tag.recipeCount ?? 0) > 0) && nameKey(tag).includes(key))
    .sort(
      (a, b) =>
        rank(a) - rank(b) || (b.recipeCount ?? 0) - (a.recipeCount ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .slice(0, limit)
}

// --- Planer (Backend #658, spec B-P). Personal entries in the mock are all the current user's.

function inMyPlans(entry: MockPlanEntry): boolean {
  return entry.groupId === null || mockData.groups.some((g) => g.id === entry.groupId && isMyGroup(g))
}

function planEntryToWire({ recipeId, ...entry }: MockPlanEntry): MealPlanEntry {
  const recipe = recipeId === null ? undefined : mockData.recipes.find((r) => r.id === recipeId)
  const visible = recipe !== undefined && isVisible(recipe)
  return {
    ...entry,
    recipe:
      recipeId === null
        ? null
        : { id: recipeId, name: visible ? recipe.name : null, mainImage: visible ? recipe.mainImage : null },
  }
}

function myPlanEntry(id: unknown): MockPlanEntry {
  const entry = mockData.mealPlan.find((e) => e.id === id && inMyPlans(e))
  if (!entry) throw entryNotFound()
  return entry
}

function myGroup(id: GroupId): Group {
  const group = mockData.groups.find((g) => g.id === id && isMyGroup(g))
  if (!group) throw new ApiError('Group not found', 404, 'NOT_FOUND', true)
  return group
}

// Rule 4: the caller must see the recipe; in a group plan every person of the group must.
function unplanableRecipe(recipeId: RecipeId, groupId: GroupId | null): ApiError | null {
  const recipe = mockData.recipes.find((r) => r.id === recipeId && isVisible(r))
  // Like the backend, an unknown recipe gets the same 422, so ids are not confirmed.
  if (groupId === null)
    return recipe ? null : new ApiError('you cannot see this recipe', 422, 'RECIPE_NOT_VISIBLE', true)
  if (!recipe || !everyoneSees(recipe, myGroup(groupId), mockData.groups))
    return new ApiError('not everyone in the group can see this recipe', 422, 'RECIPE_NOT_VISIBLE_TO_GROUP', true)
  return null
}

export async function mockRequest(type: string, payload?: unknown): Promise<unknown> {
  await delay()
  const id = (payload as { id?: number } | undefined)?.id

  if (type.startsWith('admin.')) return adminMock.handle(type, payload as Record<string, unknown> | undefined)
  if (type.startsWith('publicLinks.')) return publicLinksMock.handle(type, payload)
  if (type.startsWith('shopping.')) return shoppingMock.handle(type, payload as Record<string, unknown> | undefined)

  // Before, so a read shows changes made since; after, for a write that answers without the recipe.
  stampRecipes()
  try {
    if (type.startsWith('invites.')) return invitesMock.handle(type, payload)
    return await handleRequest(type, id, payload)
  } finally {
    stampRecipes()
  }
}

// Catalog name -> request type and payload.
const CATALOG_REQUESTS: Record<string, [type: string, payload?: unknown]> = {
  me: ['me'],
  tags: ['tags.list', { sort: 'usage' }],
  ingredients: ['ingredients.list'],
  categories: ['categories.list'],
}

async function handleRequest(type: string, id: number | undefined, payload: unknown): Promise<unknown> {
  switch (type) {
    case 'auth.register': {
      // Like the backend in REGISTRATION_MODE=invite; every other code is accepted.
      const { inviteCode } = payload as { inviteCode: string }
      if (inviteCode === INVALID_INVITE_CODE) {
        throw new ApiError('invite code is missing, unknown or already used', 403, 'INVITE_INVALID', true)
      }
      return null
    }
    case 'auth.password': {
      const { currentPassword } = payload as { currentPassword: string }
      if (currentPassword === WRONG_PASSWORD) {
        throw new ApiError('current password is wrong', 403, 'PASSWORD_INVALID', true)
      }
      return null
    }
    case 'recipes.list':
      return mockData.recipes.filter(isVisible).map(toWire)
    case 'recipes.get':
      return toWire(readableRecipe(id as RecipeId))
    // The catalog routes with their ETag (#626); null stands for 304.
    case 'catalog.load': {
      const { name, etag: known } = payload as { name: string; etag?: string }
      const [request, body] = CATALOG_REQUESTS[name]
      const value = structuredClone(await handleRequest(request, undefined, body))
      const etag = JSON.stringify(value)
      return etag === known ? null : { value, etag }
    }
    case 'recipes.syncState':
      return mockData.recipes
        .filter(isVisible)
        .map(toWire)
        .map(
          (r): RecipeSyncState => ({
            id: r.id,
            syncVersion: r.syncVersion!,
            myRole: r.myRole!,
            myAccessSince: r.myAccessSince!,
          }),
        )
        .sort((a, b) => a.id - b.id)
    case 'categories.list':
      // A snapshot, like a REST response: copy/delete change the live arrays in place. Sorted like the backend.
      return structuredClone(mockData.categories).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id - b.id)
    case 'categories.create': {
      const { input } = payload as { input: CategoryInput }
      assertCategoryInput(input)
      // Like the backend: the new category goes to the end.
      const order = Math.max(-1, ...mockData.categories.map((c) => c.order ?? 0)) + 1
      const created: UserCategory = {
        id: nextId++,
        user: CURRENT_USER_ID,
        name: input.name,
        recipes: [],
        order,
        color: input.color,
        colorLight: input.colorLight,
        colorDark: input.colorDark,
      }
      mockData.categories.push(created)
      return structuredClone(created)
    }
    case 'categories.update': {
      const { input } = payload as { input: CategoryInput }
      const category = findCategory(id)
      assertCategoryInput(input)
      Object.assign(category, {
        name: input.name,
        color: input.color,
        colorLight: input.colorLight,
        colorDark: input.colorDark,
      })
      return structuredClone(category)
    }
    case 'categories.delete': {
      mockData.categories.splice(mockData.categories.indexOf(findCategory(id)), 1)
      return undefined
    }
    case 'categories.setRecipes': {
      const { recipeIds } = payload as { recipeIds: RecipeId[] }
      const category = findCategory(id)
      const unknown = recipeIds.find((recipeId) => !mockData.recipes.some((r) => r.id === recipeId))
      if (unknown !== undefined) throw new Error(`recipe ${unknown} not found`)
      category.recipes = [...recipeIds]
      return structuredClone(category)
    }
    case 'categories.reorder': {
      const { categoryIds } = payload as { categoryIds: UserCategoryId[] }
      // Check every id first, so a bad one changes nothing.
      const listed = categoryIds.map(findCategory)
      listed.forEach((category, index) => (category.order = index))
      return undefined
    }
    case 'tags.list':
      return listTags((payload as { sort?: 'name' | 'usage' } | undefined)?.sort ?? 'name')
    case 'tags.search': {
      const { q, limit } = payload as { q: string; limit?: number }
      return searchTags(q, limit)
    }
    case 'ingredients.list':
      return mockData.ingredients
    case 'users.get': {
      const { ids } = payload as { ids: UserId[] }
      return mockData.users.filter((u) => ids.includes(u.id))
    }
    case 'me': {
      const me = mockData.users.find((u) => u.id === CURRENT_USER_ID)
      return me ? { ...me, isAdmin: adminMock.isAdmin(me.id) } : null
    }
    // Like PATCH /users/me and the profile-picture routes (#576): the name is trimmed, 1–60 characters.
    case 'users.updateMe': {
      const { input } = payload as { input: { name: string } }
      return replaceMe({ name: checkedName(input.name) })
    }
    case 'users.setProfilePicture': {
      if ((payload as { size: number }).size === 0) throw new ApiError('empty body', 422, 'UNPROCESSABLE', true)
      const { profilePicture } = replaceMe({ profilePicture: `mock-avatar-${nextId++}` })
      return { profilePicture }
    }
    case 'users.deleteProfilePicture':
      replaceMe({ profilePicture: null })
      return undefined
    case 'users.search': {
      // Like GET /users/search: case-insensitive substring of the name, never the searching user.
      const q = (payload as { q: string }).q.trim().toLowerCase()
      if (!q) throw new ApiError('q cannot be empty', 422, 'UNPROCESSABLE', true)
      return mockData.users.filter((u) => u.id !== CURRENT_USER_ID && u.name.toLowerCase().includes(q)).slice(0, 10)
    }
    // Like the backend (#479): only groups the user belongs to, by name; others are unknown (404).
    case 'groups.list':
      return structuredClone(mockData.groups.filter(isMyGroup)).sort(
        (a, b) => a.name.localeCompare(b.name, 'de') || a.id - b.id,
      )
    case 'groups.get': {
      const group = mockData.groups.find((g) => g.id === id && isMyGroup(g))
      return group ? structuredClone(group) : null
    }
    case 'groups.create': {
      const { input } = payload as { input: GroupInput }
      const created: Group = { id: nextId++, name: checkedName(input.name), owner: CURRENT_USER_ID, members: [] }
      created.members = groupMembers(input.members, created.owner)
      mockData.groups.push(created)
      return structuredClone(created)
    }
    case 'groups.update': {
      const { input } = payload as { input: Partial<GroupInput> }
      const group = ownGroup(id)
      // Check everything first, so a bad field changes nothing.
      const name = input.name === undefined ? group.name : checkedName(input.name)
      const members = input.members === undefined ? group.members : groupMembers(input.members, group.owner)
      Object.assign(group, { name, members })
      return structuredClone(group)
    }
    // Like the backend (#544): only a member leaves; the owner gets 409, anyone else 404.
    case 'groups.leave': {
      const group = mockData.groups.find((g) => g.id === id && isMyGroup(g))
      if (!group) throw new ApiError('Group not found', 404, 'NOT_FOUND', true)
      if (group.owner === CURRENT_USER_ID) throw new ApiError('Owner cannot leave', 409, 'CONFLICT', true)
      group.members = group.members.filter((m) => m !== CURRENT_USER_ID)
      mockData.recipes.forEach(dropFromCategoriesIfHidden)
      return undefined
    }
    case 'groups.delete': {
      mockData.groups.splice(mockData.groups.indexOf(ownGroup(id)), 1)
      mockData.mealPlan = mockData.mealPlan.filter((e) => e.groupId !== id)
      dropGroupShares(mockData.recipes, id as GroupId)
      mockData.recipes.forEach(dropFromCategoriesIfHidden)
      return undefined
    }
    case 'recipes.search': {
      const { query, page } = payload as { query: RecipeSearchQuery; page: number }
      // The backend filters by category; applyQuery can't, it doesn't know the categories. A recipe in any of them
      // matches (only the category page sends one, so AND vs. OR, Backend #17, doesn't matter yet).
      const wanted = query.filters?.categories ?? []
      const visible = mockData.recipes.filter(isVisible).map(toWire)
      const inCategories = wanted.length
        ? visible.filter((r) => mockData.categories.some((c) => wanted.includes(c.id) && c.recipes.includes(r.id)))
        : visible
      const groupId = query.filters?.group
      const group = groupId === undefined ? undefined : mockData.groups.find((g) => g.id === groupId && isMyGroup(g))
      if (groupId !== undefined && !group) throw new ApiError('Group not found', 404, 'NOT_FOUND', true)
      const inGroup = group ? inCategories.filter((r) => sharedWithGroup(r, group.id)) : inCategories
      const all = applyQuery(inGroup, query, CURRENT_USER_ID)
      const start = (page - 1) * PAGE_SIZE
      const items = all.slice(start, start + PAGE_SIZE)
      const cursor = start + PAGE_SIZE < all.length ? page + 1 : null
      return { items, cursor } satisfies PaginatedRecipes
    }
    // GET /health of a server from after Backend #735.
    case 'health':
      return { status: 'ok', commit: 'mock', version: '0.4.0' }
    case 'app.release':
      return { versionName: '0.5.0', size: 8_400_000 }
    // The debug build's versionCode (docs/native.md): a mock app is always up to date.
    case 'app.latest':
      return { versionName: '1.0', versionCode: 1 }
    // Like the REST branch: the search's `total` with accessRights ['owner'].
    case 'recipes.countMine':
      return mockData.recipes.filter((r) => r.owner === CURRENT_USER_ID).length
    case 'recipes.recognize':
      // Recognition takes a moment, so the review view's spinner shows in dev.
      await delay(600)
      return {
        name: 'Linsensuppe mit Kokos',
        ingredients: ['200 g rote Linsen', '1 Zwiebel', '400 ml Kokosmilch', '1 TL Curry', 'Salz'],
        steps: [
          'Zwiebel würfeln und in etwas Öl glasig dünsten.',
          'Linsen und Curry zugeben, mit 600 ml Wasser aufgießen.',
          '15 Minuten köcheln lassen, dann die Kokosmilch einrühren.',
          'Mit Salz abschmecken.',
        ],
      } satisfies RecognizedRecipe
    // Like the backend with a body (#541): the draft as sent, no „(Kopie)“, no categories (the FE sets them).
    case 'recipes.copy': {
      if (!mockData.recipes.some((r) => r.id === id)) throw new Error(`recipe ${id} not found`)
      const { input: raw } = payload as { input: CreateRecipe }
      const copy = expand({ ...raw, tags: storeTags(raw.tags) }, nextId++, CURRENT_USER_ID, freshStamps())
      mockData.recipes.push(copy)
      return savedToWire(copy)
    }
    case 'recipes.copyFromPublicLink': {
      const { recipeToken } = payload as { recipeToken: string }
      const { author: _author, sizeNote: _sizeNote, ...content } = publicLinksMock.read(recipeToken)
      const copy: Recipe = {
        ...content,
        sections: content.sections.map((section) => ({
          ...section,
          id: nextId++,
          ingredients: section.ingredients.map((line) => ({ ...line, id: nextId++ })),
        })),
        id: nextId++,
        owner: CURRENT_USER_ID,
        editors: [],
        viewers: [],
        editorGroups: [],
        viewerGroups: [],
        rating: [],
        ...freshStamps(),
      }
      mockData.recipes.push(copy)
      return savedToWire(copy)
    }
    case 'recipes.delete': {
      const index = mockData.recipes.findIndex((r) => r.id === id)
      if (index === -1) throw new Error(`recipe ${id} not found`)
      mockData.recipes.splice(index, 1)
      mockData.mealPlan = mockData.mealPlan.filter((e) => e.recipeId !== id)
      for (const category of mockData.categories) {
        category.recipes = category.recipes.filter((r) => r !== id)
      }
      return undefined
    }
    // Like the backend (#544): direct editors and viewers leave, the owner and someone with access only through a group
    // get 409, anyone else 404. Access through a group stays.
    case 'recipes.leave': {
      const recipe = mockData.recipes.find((r) => r.id === id)
      if (!recipe || !isVisible(recipe)) throw new ApiError('Recipe not found', 404, 'NOT_FOUND', true)
      if (recipe.owner === CURRENT_USER_ID) throw new ApiError('Owner cannot leave', 409, 'CONFLICT', true)
      if (roleOf(recipe, CURRENT_USER_ID) === 'other')
        throw new ApiError('Access only through a group', 409, 'CONFLICT', true)
      recipe.editors = recipe.editors.filter((u) => u !== CURRENT_USER_ID)
      recipe.viewers = recipe.viewers.filter((u) => u !== CURRENT_USER_ID)
      dropFromCategoriesIfHidden(recipe)
      return undefined
    }
    case 'recipes.create': {
      const { input: raw } = payload as { input: CreateRecipe }
      const input = { ...raw, tags: storeTags(raw.tags) }
      const created = expand(input, nextId++, CURRENT_USER_ID, freshStamps())
      mockData.recipes.push(created)
      return savedToWire(created)
    }
    case 'recipes.update': {
      const { input: raw, baseUpdatedAt } = payload as { input: CreateRecipe; baseUpdatedAt?: string }
      const index = mockData.recipes.findIndex((r) => r.id === id)
      if (index === -1) throw new Error(`recipe ${id} not found`)
      const existing = mockData.recipes[index]
      const role = myRoleOn(existing)
      if (role !== 'owner' && role !== 'editor') throw new ApiError('Access denied', 403, 'FORBIDDEN', true)
      // Like the backend (#557): compared as times, not as text; without a base there is no check.
      if (baseUpdatedAt !== undefined) {
        const base = Date.parse(baseUpdatedAt)
        if (Number.isNaN(base)) throw new ApiError('baseUpdatedAt is not a valid timestamp', 400, 'BAD_REQUEST', true)
        if (existing.updatedAt !== null && base !== Date.parse(existing.updatedAt))
          throw new ApiError('recipe was changed in the meantime', 409, 'STALE_RECIPE', true)
      }
      const input = { ...raw, tags: storeTags(raw.tags) }
      const updated = expand(input, existing.id, existing.owner, {
        createdAt: existing.createdAt,
        updatedAt: nowIso(),
        myAccessSince: existing.myAccessSince,
      })
      Object.assign(updated, membersOf(existing))
      updated.rating = existing.rating
      // Like the backend: an absent field keeps the value (the editor never sends it, #351), null clears it.
      updated.nutrition = input.nutrition === undefined ? existing.nutrition : input.nutrition
      mockData.recipes[index] = updated
      return savedToWire(updated)
    }
    case 'recipes.share': {
      // Same rules as PUT /recipes/:id/editors|viewers (#479, Backend #599).
      const { list, userIds } = payload as { list: 'editors' | 'viewers'; userIds: UserId[] }
      const { recipe, onlyAdding } = sharableRecipe(id)
      const ids = sortedIds(userIds)
      const allowed =
        list === 'editors'
          ? sameIds(ids, recipe.editors)
          : includesAll(ids, recipe.viewers) && !ids.some((u) => recipe.editors.includes(u))
      if (onlyAdding && !allowed) throw new ApiError('viewers may only add viewers', 403, 'FORBIDDEN', true)
      if (ids.length > 100) throw new ApiError('userIds accepts at most 100 entries', 422, 'UNPROCESSABLE', true)
      if (ids.includes(recipe.owner))
        throw new ApiError('userIds must not contain the owner', 422, 'UNPROCESSABLE', true)
      if (!ids.every((u) => mockData.users.some((user) => user.id === u)))
        throw new ApiError('userIds contains unknown users', 422, 'UNPROCESSABLE', true)
      const other = list === 'editors' ? 'viewers' : 'editors'
      recipe[list] = ids
      recipe[other] = recipe[other].filter((u) => !ids.includes(u))
      return structuredClone(membersOf(recipe))
    }
    case 'recipes.shareGroups': {
      // Same rules as PUT /recipes/:id/groups (Backend #598/#599).
      const { input } = payload as { input: GroupSharesInput }
      const { recipe, onlyAdding } = sharableRecipe(id)
      const next = { editors: sortedIds(input.editors), viewers: sortedIds(input.viewers) }
      const now = membersOf(recipe)
      if (onlyAdding && !(sameIds(next.editors, now.editorGroups) && includesAll(next.viewers, now.viewerGroups)))
        throw new ApiError('viewers may only add viewer groups', 403, 'FORBIDDEN', true)
      if (next.editors.length > 100 || next.viewers.length > 100)
        throw new ApiError('a list accepts at most 100 entries', 422, 'UNPROCESSABLE', true)
      if (next.editors.some((g) => next.viewers.includes(g)))
        throw new ApiError('a group must not be in both lists', 422, 'UNPROCESSABLE', true)
      // A group the caller can't see passes only in the role it already has.
      const known = (g: GroupId, current: GroupId[]) =>
        current.includes(g) || mockData.groups.some((group) => group.id === g && isMyGroup(group))
      if (
        !next.editors.every((g) => known(g, now.editorGroups)) ||
        !next.viewers.every((g) => known(g, now.viewerGroups))
      )
        throw new ApiError('unknown group', 422, 'UNPROCESSABLE', true)
      recipe.editorGroups = next.editors
      recipe.viewerGroups = next.viewers
      return structuredClone(membersOf(recipe))
    }
    case 'recipes.transferOwner': {
      // Same rules as PUT /recipes/:id/owner (#552): only the owner, only to a direct editor.
      const { userId } = payload as { userId: UserId }
      const recipe = mockData.recipes.find((r) => r.id === id)
      if (!recipe) throw new ApiError('Recipe not found', 404, 'NOT_FOUND', true)
      if (recipe.owner !== CURRENT_USER_ID) throw new ApiError('Access denied', 403, 'FORBIDDEN', true)
      if (userId === recipe.owner || !recipe.editors.includes(userId))
        throw new ApiError('userId must be a direct editor of the recipe', 422, 'UNPROCESSABLE', true)
      recipe.editors = [...recipe.editors.filter((u) => u !== userId), recipe.owner].sort((a, b) => a - b)
      recipe.owner = userId
      // The caller is an editor from now on, with a fresh access date.
      recipe.myAccessSince = new Date().toISOString()
      return structuredClone(savedToWire(recipe))
    }
    case 'comments.list':
      return [...commentsOf(id as RecipeId)]
    case 'comments.add': {
      readableRecipe(id as RecipeId)
      const text = (payload as { text: string }).text.trim()
      if (text === '' || text.length > COMMENT_MAX) throw new Error('Kommentar muss 1 bis 2000 Zeichen haben')
      const comment = { id: newCommentId(), user: CURRENT_USER_ID, createdAt: new Date().toISOString(), text }
      commentsOf(id as RecipeId).push(comment)
      return comment
    }
    case 'comments.delete': {
      const recipe = readableRecipe(id as RecipeId)
      const list = commentsOf(recipe.id)
      const index = list.findIndex((c) => c.id === (payload as { commentId: string }).commentId)
      if (index < 0) throw new Error('comment not found')
      if (list[index].user !== CURRENT_USER_ID && recipe.owner !== CURRENT_USER_ID) throw new Error('Nicht erlaubt')
      list.splice(index, 1)
      return
    }
    case 'units.mine':
      return [...new Set(mockData.recipes.filter((r) => r.owner === CURRENT_USER_ID).flatMap(unitsOf))]
    case 'myNote.get':
      readableRecipe(id as RecipeId)
      return mockNotes.get(id as RecipeId) ?? ''
    case 'myNote.set': {
      readableRecipe(id as RecipeId)
      const text = (payload as { text: string }).text.trim()
      if (text.length > MY_NOTE_MAX) throw new Error('Notiz darf höchstens 5000 Zeichen haben')
      if (text === '') mockNotes.delete(id as RecipeId)
      else mockNotes.set(id as RecipeId, text)
      return
    }
    case 'ratings.set': {
      const { rating } = payload as { rating: number }
      const recipe = readableRecipe(id as RecipeId)
      assertRating(rating)
      recipe.rating = [...recipe.rating.filter((r) => r.user !== CURRENT_USER_ID), { user: CURRENT_USER_ID, rating }]
      // A fresh object: callers hold the stored one, and React skips identical state.
      return savedToWire(recipe)
    }
    case 'ratings.clear': {
      const recipe = readableRecipe(id as RecipeId)
      recipe.rating = recipe.rating.filter((r) => r.user !== CURRENT_USER_ID)
      return savedToWire(recipe)
    }
    case 'images.upload': {
      return imageRef(nextId++)
    }
    // The mock keeps no image store: a referenced image would stay anyway, an unreferenced one has nothing to remove.
    case 'images.delete':
      return undefined
    case 'mealPlan.list':
      return inRange(mockData.mealPlan.filter(inMyPlans), payload as MealPlanRange).map(planEntryToWire)
    case 'mealPlan.create': {
      const { input } = payload as { input: MealPlanEntryInput }
      const item = newItem(mockData.mealPlan, nextId, input)
      if (item.groupId !== null) myGroup(item.groupId)
      const refused = input.recipeId === undefined ? null : unplanableRecipe(input.recipeId, item.groupId)
      if (refused) throw refused
      const entry: MockPlanEntry = { ...item, createdBy: CURRENT_USER_ID, recipeId: input.recipeId ?? null }
      nextId++
      mockData.mealPlan.push(entry)
      return planEntryToWire(entry)
    }
    case 'mealPlan.update': {
      const { patch } = payload as { patch: MealPlanEntryPatch }
      const entry = myPlanEntry(id)
      Object.assign(entry, patchedItem(mockData.mealPlan, entry, patch))
      return planEntryToWire(entry)
    }
    case 'mealPlan.remove':
      mockData.mealPlan.splice(mockData.mealPlan.indexOf(myPlanEntry(id)), 1)
      return undefined
    case 'mealPlan.copy': {
      const { input } = payload as { input: MealPlanCopyInput }
      const groupId = input.groupId ?? null
      if (groupId !== null) myGroup(groupId)
      const planable = (e: MockPlanEntry) => e.recipeId === null || unplanableRecipe(e.recipeId, groupId) === null
      const { copies, skipped } = copiedItems(mockData.mealPlan, input, () => nextId++, planable)
      const created = copies.map((e) => ({ ...e, createdBy: CURRENT_USER_ID }))
      mockData.mealPlan.push(...created)
      return { data: created.map(planEntryToWire), skipped }
    }
    default:
      throw new Error(`[mock] no handler for message type "${type}"`)
  }
}
