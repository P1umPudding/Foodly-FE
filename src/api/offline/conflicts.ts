// Offline changes the server rejected during the upload (O4): kept as entries the user can copy and dismiss, never
// merged. Each entry is a self-contained snapshot, so it still reads right after the recipe or category is gone.
import { formatSize } from '../../cook/size'
import { ApiError } from '../http'
import type { CreateRecipe, IngredientId, RecipeId } from '../protocol'
import type { QueuedOp } from './queue'
import { formatRating } from '../views'

export type Conflict = {
  id: string
  recipeId: RecipeId | null
  name: string
  action: string
  message: string
  text: string
  at: number
  // Since #392, so older stored entries lack them. `tempId` only on a rejected create; `status` when the error had one.
  tempId?: RecipeId
  status?: number
}

// The recipe itself is gone for this user: the server dropped it, never created it, or no longer lets them see it.
export const isRemovedConflict = (c: Conflict): boolean =>
  c.tempId !== undefined || c.status === 404 || c.status === 403

// 401 is an expired session, 408/429 are transient: those keep the edit waiting like an outage.
const RETRYABLE = new Set([401, 408, 429])

export const isConflictError = (e: unknown): boolean =>
  e instanceof ApiError && e.status >= 400 && e.status < 500 && !RETRYABLE.has(e.status)

// 409 from PUT /recipes/{id} with an outdated baseUpdatedAt (#557, #558). By code: the server's message is English.
export const isStaleError = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 409 && e.code === 'STALE_RECIPE'
export const STALE_RECIPE_TEXT = 'Das Rezept wurde inzwischen an anderer Stelle geändert.'

export const isGoneError = (e: unknown): boolean => e instanceof ApiError && e.status === 404

// For the sync: a cached recipe the server no longer hands out (deleted, or access withdrawn).
export const isRemovedError = (e: unknown): boolean => e instanceof ApiError && (e.status === 404 || e.status === 403)

export const errorStatus = (e: unknown): number | undefined => (e instanceof ApiError ? e.status : undefined)

export type DescribeContext = {
  recipeName?: string
  categoryName?: string
  ingredientName: (id: IngredientId) => string | undefined
}

const ACTIONS: Record<QueuedOp['kind'], string> = {
  create: 'Neues Rezept anlegen',
  update: 'Rezept bearbeiten',
  delete: 'Rezept löschen',
  rating: 'Bewertung ändern',
  categoryRecipe: 'Kategorie des Rezepts ändern',
  categoryRecipes: 'Rezepte der Kategorie ändern',
  shoppingCheck: 'Artikel abhaken',
}

export function describeOp(op: QueuedOp, ctx: DescribeContext): { name: string; action: string; text: string } {
  const action = ACTIONS[op.kind]
  switch (op.kind) {
    case 'create':
    case 'update':
      return { name: op.input.name || ctx.recipeName || fallbackName(op), action, text: recipeText(op.input, ctx) }
    case 'categoryRecipe': {
      const name = ctx.recipeName ?? `Rezept #${op.recipeId}`
      const change = op.add ? `Zu „${op.categoryName}“ hinzufügen` : `Aus „${op.categoryName}“ entfernen`
      return { name, action: change, text: `${name}\n${change}` }
    }
    case 'categoryRecipes': {
      const name = ctx.categoryName ?? `Kategorie #${op.categoryId}`
      return { name, action, text: `${action}: ${name}` }
    }
    case 'shoppingCheck':
      return { name: op.name, action, text: `${op.name}: ${op.checked ? 'erledigt' : 'offen'}` }
    case 'rating': {
      const name = ctx.recipeName ?? fallbackName(op)
      const rating = op.rating === null ? 'Bewertung entfernen' : `Bewertung: ${formatRating(op.rating)} von 5`
      return { name, action, text: `${name}\n${rating}` }
    }
    case 'delete': {
      const name = op.name ?? ctx.recipeName ?? fallbackName(op)
      return { name, action, text: `${action}: ${name}` }
    }
  }
}

const fallbackName = (op: QueuedOp) => (op.kind === 'create' || !('id' in op) ? 'Neues Rezept' : `Rezept #${op.id}`)

const join = (...parts: (string | null | undefined)[]) =>
  parts
    .map((p) => p?.trim())
    .filter(Boolean)
    .join(' ')

// Plain text to paste back into the editor by hand; images can't travel through the clipboard.
export function recipeText(input: CreateRecipe, ctx: Pick<DescribeContext, 'ingredientName'>): string {
  const lines = [input.name]
  const size = join(
    input.sizeNumber === null ? null : formatSize(input.sizeNumber),
    input.sizeText,
    input.sizeNote && `· ${input.sizeNote}`,
  )
  if (size) lines.push(`Portionen: ${size}`)
  const times = [
    input.workMinutes != null ? `Arbeitszeit ${input.workMinutes} min` : null,
    input.overallMinutes != null ? `Gesamtzeit ${input.overallMinutes} min` : null,
    input.time,
  ].filter(Boolean)
  if (times.length) lines.push(`Zeit: ${times.join(', ')}`)
  for (const section of input.sections) {
    const ingredients = section.ingredients.map((i) =>
      join(
        i.amountPrefix,
        i.amount,
        i.unit,
        i.ingredient !== null ? i.displayName || ctx.ingredientName(i.ingredient) : null,
        i.text,
      ),
    )
    if (ingredients.length) lines.push('', 'Zutaten:', ...ingredients.map((i) => `- ${i}`))
    if (section.steps.length) lines.push('', 'Zubereitung:', ...section.steps.map((s, n) => `${n + 1}. ${s}`))
  }
  if (input.notes.length) lines.push('', 'Notizen:', ...input.notes)
  return lines.join('\n')
}
