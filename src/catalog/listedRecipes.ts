// Recipe lists report the ids they loaded, so the category catalog can tell when it is behind (#636). Its own module,
// not part of CatalogProvider's exports: without a provider (tests, or a mocked CatalogProvider) reporting is a no-op.
import { createContext, useContext } from 'react'
import type { RecipeId } from '../api/protocol'

export const ListedRecipesContext = createContext<(ids: readonly RecipeId[]) => void>(() => {})

export function useNoteListedRecipes(): (ids: readonly RecipeId[]) => void {
  return useContext(ListedRecipesContext)
}
