// Comments on a recipe created offline (#452): until the upload it has only a temp id the server doesn't know, so its
// comments wait in the stub storage and the upload sends them (takeTempNoteAndComments). Every other comment lives on
// the server. Own module so src/api/index.ts loads it on demand.

import { COMMENTS_KEY, isRecord, stubStore, stubUserId } from './stubs'
import type { RecipeId, UserId } from './protocol'

// `id` is a string: the server's number (commentFromWire) or a local UUID for a comment still waiting here.
export type RecipeComment = { id: string; user: UserId; createdAt: string; text: string }

export const COMMENT_MAX = 2000

type CommentStore = Record<string, unknown>

function isComment(value: unknown): value is RecipeComment {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.user === 'number' &&
    typeof value.createdAt === 'string' &&
    typeof value.text === 'string'
  )
}

export function newCommentId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `c${Date.now()}-${Math.random()}`
}

// Oldest first, so the newest sits at the bottom next to the input.
export function readTempComments(recipeId: RecipeId): RecipeComment[] {
  const list = stubStore.read<CommentStore>(COMMENTS_KEY, {})[recipeId]
  return (Array.isArray(list) ? list.filter(isComment) : []).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

function writeTempComments(recipeId: RecipeId, comments: RecipeComment[]): void {
  const store = stubStore.read<CommentStore>(COMMENTS_KEY, {})
  stubStore.write(COMMENTS_KEY, { ...store, [recipeId]: comments })
}

export function addTempComment(recipeId: RecipeId, text: string, now = new Date()): RecipeComment {
  const user = stubUserId()
  if (user === null) throw new Error('Nicht angemeldet')
  const trimmed = text.trim()
  if (trimmed === '') throw new Error('Kommentar ist leer')
  const comment = { id: newCommentId(), user, createdAt: now.toISOString(), text: trimmed.slice(0, COMMENT_MAX) }
  writeTempComments(recipeId, [...readTempComments(recipeId), comment])
  return comment
}

// Only the creator can have written here (the recipe exists on this device alone), so no permission check.
export function deleteTempComment(recipeId: RecipeId, commentId: string): void {
  writeTempComments(
    recipeId,
    readTempComments(recipeId).filter((c) => c.id !== commentId),
  )
}
