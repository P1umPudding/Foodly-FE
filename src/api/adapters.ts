import type { Recipe, RecipePreview, RecipeCommentWire } from './protocol'
import type { RecipeComment } from './comments'

// The list endpoints return a preview without sections/notes/images. The list UI
// never reads those, so fill them empty to satisfy the Recipe shape.
export function previewToRecipe(preview: RecipePreview): Recipe {
  return { ...preview, sections: [], notes: [], images: [] }
}

// The FE's comment ids are strings: comments of a recipe created offline get a local UUID until the upload (#452).
export function commentFromWire(wire: RecipeCommentWire): RecipeComment {
  return { id: String(wire.id), user: wire.user, createdAt: wire.createdAt, text: wire.text }
}
