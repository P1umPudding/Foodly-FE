// An in-memory backend for the offline sync tests (#625): several users, groups, roles and the version rules of backend
// #624. Unlike the app's mock (one user's view, versions from a content comparison) every write raises `syncVersion`
// itself, like the triggers, and `updatedAt` only moves with the content.
import { applyQuery } from '../list/query'
import { ApiError, NetworkError } from '../api/http'
import type { SyncDeps } from '../api/offline/sync'
import type { UploadDeps } from '../api/offline/queue'
import type {
  CreateRecipe,
  ImageRef,
  Recipe,
  RecipeAccessRight,
  RecipeId,
  RecipeSyncState,
  UserId,
} from '../api/protocol'

type GroupRole = 'editor' | 'viewer'
type Access = { role: RecipeAccessRight; since: string }
type StoredRecipe = Omit<Recipe, 'myRole' | 'myAccessSince' | 'syncVersion' | 'updatedAt'> & {
  updatedAt: string
  syncVersion: number
  groups: Record<number, GroupRole>
  // When each way in was opened, per user; a group's date is the group share's or the membership's, whichever is later.
  since: Record<UserId, string>
  groupSince: Record<number, string>
}
type StoredGroup = { id: number; members: Record<UserId, string> }

const notFound = () => new ApiError('Recipe not found', 404, 'NOT_FOUND', true)
const forbidden = () => new ApiError('Access denied', 403, 'FORBIDDEN', true)
export const imageRef = (id: number): ImageRef => ({ id, hash: `hash-${id}`, name: null })

export function recipeInput(name: string, change: Partial<CreateRecipe> = {}): CreateRecipe {
  return {
    name,
    tags: [],
    source: null,
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: 4,
    sizeText: '{Portionen}',
    notes: [],
    mainImage: null,
    images: [],
    sections: [
      {
        name: null,
        steps: [`${name} kochen.`],
        ingredients: [{ ingredient: null, text: 'Salz', amount: '1', amountPrefix: null, unit: 'TL' }],
      },
    ],
    ...change,
  } as CreateRecipe
}

export class SyncServer {
  recipes = new Map<RecipeId, StoredRecipe>()
  groups = new Map<number, StoredGroup>()
  requests: string[] = []
  bytes = 0
  // The connection drops once this many further requests went through.
  dropAfter: number | null = null
  // Runs after a request was answered, i.e. while the client still works on the answer.
  onAnswer: ((request: string) => void) | null = null
  private clock = Date.parse('2026-01-01T00:00:00Z')
  private nextId = 1

  save() {
    return structuredClone({ recipes: this.recipes, groups: this.groups, clock: this.clock, nextId: this.nextId })
  }

  load(saved: ReturnType<SyncServer['save']>): void {
    const { recipes, groups, clock, nextId } = structuredClone(saved)
    Object.assign(this, { recipes, groups, clock, nextId })
  }

  private now(): string {
    this.clock += 1000
    return new Date(this.clock).toISOString().replace('.000Z', '+00:00')
  }

  private stored(id: RecipeId): StoredRecipe {
    const recipe = this.recipes.get(id)
    if (!recipe) throw notFound()
    return recipe
  }

  // The best role of all ways in and the earliest date of any of them, like the backend's `recipe_access`.
  access(recipe: StoredRecipe, user: UserId): Access | null {
    if (recipe.owner === user) return { role: 'owner', since: recipe.since[user] }
    const ways: Access[] = []
    if (recipe.editors.includes(user)) ways.push({ role: 'editor', since: recipe.since[user] })
    if (recipe.viewers.includes(user)) ways.push({ role: 'viewer', since: recipe.since[user] })
    for (const [id, role] of Object.entries(recipe.groups)) {
      const joined = this.groups.get(Number(id))?.members[user]
      const shared = recipe.groupSince[Number(id)]
      if (joined) ways.push({ role, since: joined > shared ? joined : shared })
    }
    if (!ways.length) return null
    return {
      role: ways.some((way) => way.role === 'editor') ? 'editor' : 'viewer',
      since: ways.map((way) => way.since).sort()[0],
    }
  }

  view(id: RecipeId, user: UserId): Recipe {
    const recipe = this.stored(id)
    const access = this.access(recipe, user)
    if (!access) throw forbidden()
    const { groups, since: _, groupSince: __, ...wire } = recipe
    const inRole = (role: GroupRole) =>
      Object.keys(groups)
        .map(Number)
        .filter((g) => groups[g] === role)
    return structuredClone({
      ...wire,
      editorGroups: inRole('editor'),
      viewerGroups: inRole('viewer'),
      myRole: access.role,
      myAccessSince: access.since,
    })
  }

  visible(user: UserId): Recipe[] {
    return [...this.recipes.values()].filter((r) => this.access(r, user)).map((r) => this.view(r.id, user))
  }

  // --- Changes, by whoever. Each raises the version like the backend's triggers.

  private expand(input: CreateRecipe) {
    const { mainImage, images, sections, ...content } = input
    return structuredClone({
      ...content,
      mainImage: mainImage === null ? null : imageRef(mainImage),
      images: images.map(imageRef),
      sections: sections.map((section) => ({
        ...section,
        id: this.nextId++,
        ingredients: section.ingredients.map((line) => ({
          ...line,
          id: this.nextId++,
          ingredient: line.ingredient === null ? null : { id: line.ingredient, name: `Zutat ${line.ingredient}` },
        })),
      })),
    })
  }

  create(owner: UserId, input: CreateRecipe): RecipeId {
    const now = this.now()
    const id = this.nextId++
    this.recipes.set(id, {
      ...this.expand(input),
      id,
      owner,
      editors: [],
      viewers: [],
      rating: [],
      createdAt: now,
      updatedAt: now,
      syncVersion: 1,
      groups: {},
      since: { [owner]: now },
      groupSince: {},
    } as StoredRecipe)
    return id
  }

  private change(id: RecipeId, change: (recipe: StoredRecipe) => void): void {
    const recipe = this.stored(id)
    change(recipe)
    recipe.syncVersion++
  }

  edit(id: RecipeId, change: Partial<CreateRecipe>): void {
    const { mainImage, images, ...content } = change
    this.change(id, (r) =>
      Object.assign(r, structuredClone(content), {
        ...(mainImage !== undefined && { mainImage: mainImage === null ? null : imageRef(mainImage) }),
        ...(images !== undefined && { images: images.map(imageRef) }),
        updatedAt: this.now(),
      }),
    )
  }

  rate(id: RecipeId, user: UserId, rating: number | null): void {
    this.change(id, (r) => {
      r.rating = r.rating.filter((x) => x.user !== user)
      if (rating !== null) r.rating = [...r.rating, { user, rating }].sort((a, b) => a.user - b.user)
    })
  }

  share(id: RecipeId, user: UserId, role: GroupRole | null): void {
    this.change(id, (r) => {
      if (r.owner === user) return
      r.editors = r.editors.filter((u) => u !== user)
      r.viewers = r.viewers.filter((u) => u !== user)
      if (role === 'editor') r.editors.push(user)
      if (role === 'viewer') r.viewers.push(user)
      r.since[user] = this.now()
    })
  }

  shareWithGroup(id: RecipeId, group: number, role: GroupRole | null): void {
    this.change(id, (r) => {
      if (role === null) delete r.groups[group]
      else {
        r.groups[group] = role
        r.groupSince[group] = this.now()
      }
    })
  }

  transfer(id: RecipeId, to: UserId): void {
    this.change(id, (r) => {
      if (r.owner === to) return
      const now = this.now()
      r.editors = [...r.editors.filter((u) => u !== to), r.owner]
      r.viewers = r.viewers.filter((u) => u !== to)
      r.since = { ...r.since, [r.owner]: now, [to]: now }
      r.owner = to
    })
  }

  remove(id: RecipeId): void {
    this.recipes.delete(id)
  }

  // Membership is no change of the recipe: only the member's role and access date follow.
  setMember(group: number, user: UserId, member: boolean): void {
    const g = this.groups.get(group) ?? { id: group, members: {} }
    this.groups.set(group, g)
    if (member) g.members[user] ??= this.now()
    else delete g.members[user]
  }

  // --- Requests

  private async request<T>(name: string, answer: () => T): Promise<T> {
    if (this.dropAfter !== null && this.dropAfter-- <= 0) {
      this.dropAfter = 0
      throw new NetworkError('offline')
    }
    this.requests.push(name)
    const value = answer()
    this.bytes += new TextEncoder().encode(JSON.stringify(value) ?? '').length
    this.onAnswer?.(name)
    return Promise.resolve(value)
  }

  count(prefix: string): number {
    return this.requests.filter((r) => r.startsWith(prefix)).length
  }

  resetCount(): void {
    this.requests = []
    this.bytes = 0
  }

  syncDeps(user: UserId, { pageSize = 20 } = {}) {
    return {
      catalogs: {},
      getRecipe: (id: RecipeId) => this.request(`GET recipe ${id}`, () => this.view(id, user)),
      getSyncState: () =>
        this.request('GET sync-state', () => ({
          data: this.visible(user)
            .sort((a, b) => a.id - b.id)
            .map((r) => ({
              id: r.id,
              syncVersion: r.syncVersion!,
              myRole: r.myRole!,
              myAccessSince: r.myAccessSince!,
            })) satisfies RecipeSyncState[],
        })).then((r) => r.data),
      searchRecipes: (query, page) =>
        this.request('POST search', () => {
          const wanted = query.filters?.accessRights ?? []
          const all = applyQuery(
            // applyQuery knows only direct shares, so a role through a group is matched here.
            this.visible(user)
              .filter((r) => wanted.includes(r.myRole!))
              .map((r) => ({ ...r, owner: user })),
            { sort: query.sort },
            user,
          )
          const start = (page - 1) * pageSize
          return {
            items: all.slice(start, start + pageSize).map((r) => ({ ...r, sections: [], notes: [], images: [] })),
            cursor: start + pageSize < all.length ? page + 1 : null,
          }
        }),
    } satisfies SyncDeps
  }

  uploadDeps(user: UserId): UploadDeps {
    const mayEdit = (id: RecipeId) => {
      const access = this.access(this.stored(id), user)
      if (!access || access.role === 'viewer') throw forbidden()
    }
    return {
      createRecipe: (input) => this.request('POST recipe', () => this.view(this.create(user, input), user)),
      updateRecipe: (id, input, base) =>
        this.request(`PUT recipe ${id}`, () => {
          mayEdit(id)
          if (base !== undefined && Date.parse(base) !== Date.parse(this.stored(id).updatedAt))
            throw new ApiError('recipe was changed in the meantime', 409, 'STALE_RECIPE', true)
          this.change(id, (r) => Object.assign(r, this.expand(input), { updatedAt: this.now() }))
          return this.view(id, user)
        }),
      deleteRecipe: (id) =>
        this.request(`DELETE recipe ${id}`, () => {
          if (this.stored(id).owner !== user) throw forbidden()
          this.remove(id)
        }),
      setRating: (id, rating) =>
        this.request(`PUT rating ${id}`, () => {
          if (!this.access(this.stored(id), user)) throw forbidden()
          this.rate(id, user, rating)
        }),
      setCategoryRecipes: () => Promise.resolve(undefined),
      addToCategory: () => Promise.resolve(undefined),
      removeFromCategory: () => Promise.resolve(undefined),
    }
  }
}
