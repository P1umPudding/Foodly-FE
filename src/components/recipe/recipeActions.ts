// Which actions the recipe detail's header ⋯ menu would hold. An ⋯ needs at least two (design.md §3, #520): with
// exactly one, the page shows that action as an icon button instead.
export type RecipeAction = 'check' | 'wake' | 'plan' | 'copy' | 'offline' | 'leave' | 'delete'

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
    // The header's „Einplanen“ and copy icons are desktop only: phones keep the row for the pencil, every role plans
    // (#669) and copies (#542) from here.
    actions.push('plan', 'copy')
  }
  if (offlineEnabled) actions.push('offline')
  // The owner deletes; everyone else can only take the recipe off their own list (#544).
  actions.push(owner ? 'delete' : 'leave')
  return actions
}
