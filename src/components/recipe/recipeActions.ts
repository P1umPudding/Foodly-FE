// Which actions the recipe detail's header ⋯ menu holds. Always at least two (design.md §3, #520): everyone exports
// (#646), and deletes or leaves.
export type RecipeAction = 'check' | 'wake' | 'plan' | 'shop' | 'copy' | 'offline' | 'export' | 'leave' | 'delete'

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
    // The header's „Einplanen“, „Auf Einkaufsliste“ and copy icons are desktop only: phones keep the row for the
    // pencil, every role plans (#669), shops (#826) and copies (#542) from here.
    actions.push('plan', 'shop', 'copy')
  }
  if (offlineEnabled) actions.push('offline')
  actions.push('export')
  // The owner deletes; everyone else can only take the recipe off their own list (#544).
  actions.push(owner ? 'delete' : 'leave')
  return actions
}
