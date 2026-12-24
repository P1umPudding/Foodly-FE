// Who may do what with a mock recipe, group shares included (Backend #598/#599). The app itself reads the answer from
// `myRole`; only the mock, standing in for the server, has to work it out.
import type { Group, GroupId, Recipe, UserId } from '../api/protocol'
import { groupMemberIds, roleOf, sharedWithGroup, type Role } from '../api/views'

// The highest role over ownership, the direct lists and the groups the user is in.
export function effectiveRole(recipe: Recipe, groups: Group[], user: UserId): Role {
  const direct = roleOf(recipe, user)
  if (direct === 'owner' || direct === 'editor') return direct
  const mine = groups.filter((g) => groupMemberIds(g).includes(user)).map((g) => g.id)
  if (mine.some((id) => recipe.editorGroups?.includes(id))) return 'editor'
  return direct === 'viewer' || mine.some((id) => sharedWithGroup(recipe, id)) ? 'viewer' : 'other'
}

// The group plan's rule: every current person of the group sees the recipe, in whatever way.
export function everyoneSees(recipe: Recipe, group: Group, groups: Group[]): boolean {
  return groupMemberIds(group).every((id) => effectiveRole(recipe, groups, id) !== 'other')
}

export function dropGroupShares(recipes: Recipe[], group: GroupId): void {
  for (const recipe of recipes) {
    recipe.editorGroups = recipe.editorGroups?.filter((g) => g !== group)
    recipe.viewerGroups = recipe.viewerGroups?.filter((g) => g !== group)
  }
}
