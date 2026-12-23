// Which recipes an export takes (#646).
import type { Recipe, RecipeId, UserId } from '../api/protocol'

export type ExportSelection = 'own' | 'all' | 'picked'

export function selectedIds(
  selection: ExportSelection,
  recipes: readonly Recipe[],
  picked: ReadonlySet<RecipeId>,
  userId: UserId | null,
): RecipeId[] {
  // Not filtered from the list: the ⋯ menu's recipe is picked before the list has loaded.
  if (selection === 'picked') return [...picked]
  return recipes.filter((r) => selection === 'all' || r.owner === userId).map((r) => r.id)
}
