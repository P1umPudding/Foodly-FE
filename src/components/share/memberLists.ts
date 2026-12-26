// Who a recipe (#480) or category (#879) is shared with, as four lists: what the picker shows, what the server holds, and
// the changes made in between.
import type { RecipeMembers } from '../../api/protocol'
import type { PickedGroup, PickedPerson } from '../people/PeoplePicker'

export type Lists = { editors: number[]; viewers: number[] }

// The picker's entries for lists as the server holds them.
export function pickedFrom<T extends PickedPerson | PickedGroup>({ editors, viewers }: Lists): T[] {
  return [
    ...editors.map((id) => ({ id, role: 'editor', initialRole: 'editor' }) as T),
    ...viewers.filter((id) => !editors.includes(id)).map((id) => ({ id, role: 'viewer', initialRole: 'viewer' }) as T),
  ]
}

const sameIds = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id))

const idsWith = (role: 'editor' | 'viewer', picked: (PickedPerson | PickedGroup)[]) =>
  picked.filter((p) => p.role === role).map((p) => p.id)
export const listsOf = (people: PickedPerson[], groups: PickedGroup[]): RecipeMembers => ({
  editors: idsWith('editor', people),
  viewers: idsWith('viewer', people),
  editorGroups: idsWith('editor', groups),
  viewerGroups: idsWith('viewer', groups),
})
export const samePeople = (a: RecipeMembers, b: RecipeMembers) =>
  sameIds(a.editors, b.editors) && sameIds(a.viewers, b.viewers)
export const sameGroups = (a: RecipeMembers, b: RecipeMembers) =>
  sameIds(a.editorGroups, b.editorGroups) && sameIds(a.viewerGroups, b.viewerGroups)

export const groupsOf = (m: RecipeMembers): Lists => ({ editors: m.editorGroups, viewers: m.viewerGroups })
export const roleIn = (l: Lists, id: number) =>
  l.editors.includes(id) ? 'editor' : l.viewers.includes(id) ? 'viewer' : null

// `now` with what changed from `base` to `wanted`. Someone added here who got in meanwhile keeps the higher role.
function mergeLists(now: Lists, base: Lists, wanted: Lists): Lists {
  const ids = [...new Set([...now.editors, ...now.viewers, ...wanted.editors, ...wanted.viewers])]
  const roleOfId = (id: number) => {
    const [is, was, want] = [roleIn(now, id), roleIn(base, id), roleIn(wanted, id)]
    if (want === was) return is
    return was === null && is === 'editor' ? is : want
  }
  return {
    editors: ids.filter((id) => roleOfId(id) === 'editor'),
    viewers: ids.filter((id) => roleOfId(id) === 'viewer'),
  }
}

export function applyChanges(now: RecipeMembers, base: RecipeMembers, wanted: RecipeMembers): RecipeMembers {
  const people = mergeLists(now, base, wanted)
  const groups = mergeLists(groupsOf(now), groupsOf(base), groupsOf(wanted))
  return { ...people, editorGroups: groups.editors, viewerGroups: groups.viewers }
}

// The picker's entries for lists read again while it is open. Whoever was there keeps their place.
export function pickedAgain<T extends PickedPerson | PickedGroup>(picked: T[], wanted: Lists, server: Lists): T[] {
  const ids = new Set([...picked.map((p) => p.id), ...wanted.editors, ...wanted.viewers])
  return [...ids].flatMap((id) => {
    const role = roleIn(wanted, id)
    return role ? [{ id, role, initialRole: roleIn(server, id) } as T] : []
  })
}

const allIds = (l: Lists) => [...l.editors, ...l.viewers]
export const lacksSomeone = (wanted: Lists, server: Lists) => allIds(server).some((id) => roleIn(wanted, id) === null)

export function onlyKnown(members: RecipeMembers, ...known: RecipeMembers[]): RecipeMembers {
  const people = new Set(known.flatMap((m) => [...m.editors, ...m.viewers]))
  const groups = new Set(known.flatMap((m) => [...m.editorGroups, ...m.viewerGroups]))
  return {
    editors: members.editors.filter((id) => people.has(id)),
    viewers: members.viewers.filter((id) => people.has(id)),
    editorGroups: members.editorGroups.filter((id) => groups.has(id)),
    viewerGroups: members.viewerGroups.filter((id) => groups.has(id)),
  }
}
