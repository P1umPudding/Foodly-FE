import { createContext, useContext } from 'react'
import type { TagId } from '../api/protocol'

// A tag created from a recipe text (#569) also goes onto the recipe's tags: the backend creates tags only from
// `recipe.tags`, and GET /tags lists only curated tags and tags on visible recipes, so a tag living only in a `{…}`
// token would be unknown on the next load. RecipeEditor provides it; elsewhere it does nothing.
export const TagFieldContext = createContext<{ addRecipeTag: (id: TagId) => void }>({ addRecipeTag: () => {} })

export const useAddRecipeTag = () => useContext(TagFieldContext).addRecipeTag
