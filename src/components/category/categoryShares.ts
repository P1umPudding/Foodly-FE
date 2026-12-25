// Saving who a category is shared with (#879): one request per changed person or group, so nobody else's entry is touched.
import { ApiError, foodly } from '../../api'
import type { CategoryMembers, CategoryRole, GroupId, RecipeMembers, UserCategoryId, UserId } from '../../api/protocol'
import { applyChanges, groupsOf, onlyKnown, roleIn, type Lists } from '../share/memberLists'
import { isDenied } from '../share/shareErrors'

export type ShareChange =
  | { kind: 'person'; id: UserId; role: CategoryRole | null }
  | { kind: 'group'; id: GroupId; role: CategoryRole | null }

export function listsFrom({ members, groups }: CategoryMembers): RecipeMembers {
  return {
    editors: members.filter((m) => m.role === 'editor').map((m) => m.userId),
    viewers: members.filter((m) => m.role === 'viewer').map((m) => m.userId),
    editorGroups: groups.filter((g) => g.role === 'editor').map((g) => g.groupId),
    viewerGroups: groups.filter((g) => g.role === 'viewer').map((g) => g.groupId),
  }
}

function changesIn(from: Lists, to: Lists): { id: number; role: CategoryRole | null }[] {
  const ids = [...new Set([...from.editors, ...from.viewers, ...to.editors, ...to.viewers])]
  return ids
    .map((id): { id: number; role: CategoryRole | null } => ({ id, role: roleIn(to, id) }))
    .filter(({ id, role }) => role !== roleIn(from, id))
}

export function shareChanges(from: RecipeMembers, to: RecipeMembers): ShareChange[] {
  const changes: ShareChange[] = [
    ...changesIn(from, to).map((c) => ({ kind: 'person' as const, ...c })),
    ...changesIn(groupsOf(from), groupsOf(to)).map((c) => ({ kind: 'group' as const, ...c })),
  ]
  // Removals first: a full category (100 people) has room for the new ones only then.
  return [...changes.filter((c) => c.role === null), ...changes.filter((c) => c.role !== null)]
}

const send = (category: UserCategoryId, { kind, id, role }: ShareChange): Promise<unknown> => {
  if (kind === 'person')
    return role ? foodly.setCategoryMember(category, id, role) : foodly.removeCategoryMember(category, id)
  return role ? foodly.setCategoryGroup(category, id, role) : foodly.removeCategoryGroup(category, id)
}

export type SaveResult = {
  // What the server refused or never got.
  failed: ShareChange[]
  // The lists as the server holds them after a failure; null when they could not be read either.
  now: RecipeMembers | null
  // What did get saved, on top of what was there: the base for the next try. Only entries the caller knows.
  held: RecipeMembers
}

function withChange(lists: RecipeMembers, { kind, id, role }: ShareChange): RecipeMembers {
  const put = ({ editors, viewers }: Lists): Lists => ({
    editors: [...editors.filter((e) => e !== id), ...(role === 'editor' ? [id] : [])],
    viewers: [...viewers.filter((v) => v !== id), ...(role === 'viewer' ? [id] : [])],
  })
  if (kind === 'person') return { ...lists, ...put(lists) }
  const groups = put(groupsOf(lists))
  return { ...lists, editorGroups: groups.editors, viewerGroups: groups.viewers }
}

// `base`: what the choices in `wanted` were made on. Whoever joined since then stays. Throws when nothing was sent, or when
// the category can no longer be shared (403/404).
export async function saveCategoryShares(
  category: UserCategoryId,
  base: RecipeMembers,
  wanted: RecipeMembers,
): Promise<SaveResult> {
  const before = listsFrom(await foodly.getCategoryMembers(category))
  const changes = shareChanges(before, applyChanges(before, base, wanted))
  const failed: ShareChange[] = []
  let held = before
  for (const [i, change] of changes.entries()) {
    try {
      await send(category, change)
      held = withChange(held, change)
    } catch (e) {
      if (isDenied(e)) throw e
      // A refusal is about this one person or group, anything else would hit the rest, too.
      const onlyThis = e instanceof ApiError && e.status < 500 && e.status !== 429
      failed.push(...(onlyThis ? [change] : changes.slice(i)))
      if (!onlyThis) break
    }
  }
  held = onlyKnown(held, base, wanted)
  if (failed.length === 0) return { failed, now: null, held }
  return { failed, now: await foodly.getCategoryMembers(category).then(listsFrom, () => null), held }
}
