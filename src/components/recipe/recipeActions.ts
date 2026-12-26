// Which actions the recipe detail's header ⋯ menu holds. Usually at least two; a single one gets its own button instead
// (design.md §3, #520), and that can only be „export“ (#646), which everyone has.
export type RecipeAction = 'check' | 'wake' | 'plan' | 'shop' | 'copy' | 'offline' | 'export' | 'leave' | 'delete'

export function recipeMenuActions({
  isDesktop,
  owner,
  canLeave,
  offlineEnabled,
  wakeSupported,
}: {
  isDesktop: boolean
  owner: boolean
  // A direct share, or access through a category, which the dialog then explains (#880). Access through a group only ends
  // by leaving the group (the server's 409, #600).
  canLeave: boolean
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
  if (owner) actions.push('delete')
  else if (canLeave) actions.push('leave')
  return actions
}
