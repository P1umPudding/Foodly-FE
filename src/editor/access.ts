// UX only, not a security boundary — the backend 403s regardless.
import type { Recipe, UserId } from '../api/protocol'
import { myRole } from '../api/views'

export function canEdit(recipe: Recipe, userId: UserId | null): boolean {
  const role = myRole(recipe, userId)
  return role === 'owner' || role === 'editor'
}

export function isOwner(recipe: Recipe, userId: UserId | null): boolean {
  return userId !== null && recipe.owner === userId
}
