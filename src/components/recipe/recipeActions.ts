// Which actions the recipe detail's header ⋯ menu would hold. An ⋯ needs at least two (design.md §6, #520): with
// exactly one, the page shows that action as an icon button instead.
export type RecipeAction = 'check' | 'wake' | 'offline' | 'delete'

export function recipeMenuActions({
  isDesktop,
  owner,
  offlineEnabled,
  wakeSupported,
}: {
  isDesktop: boolean
  owner: boolean
  offlineEnabled: boolean
  wakeSupported: boolean
}): RecipeAction[] {
  const actions: RecipeAction[] = []
  // On desktop both toggles sit in the action row; phones have no room for them there (#301).
  if (!isDesktop) {
    actions.push('check')
    if (wakeSupported) actions.push('wake')
  }
  if (offlineEnabled) actions.push('offline')
  if (owner) actions.push('delete')
  return actions
}
