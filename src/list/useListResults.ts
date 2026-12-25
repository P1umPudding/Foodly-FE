// What a list state shows: the search, its hits after the filters that run in the browser, and the filter bar's
// options. Shared by the recipe list and the dialog that adds recipes to a category (#899), so both find the same.
import { useCategories, useCurrentUserId, useIngredients, useTags } from '../catalog/CatalogProvider'
import { useRecipeSearch } from '../hooks/useRecipeSearch'
import { canViewRecipe } from '../api/views'
import { byFrequency, recipeIngredientIds, usedIngredients } from './counts'
import { inSelectedCategory } from './filter'
import { buildSearchQuery } from './query'
import { matchesSearch } from './search'
import type { ListState } from './state'

export function useListResults(state: ListState) {
  const currentUserId = useCurrentUserId()
  const tags = useTags()
  const ingredients = useIngredients()

  // Server-side filter/sort/pagination. Query changes (by value) reset to page 1.
  const search = useRecipeSearch(buildSearchQuery(state))
  const categoriesCatalog = useCategories()

  // Access guard is redundant (backend enforces it) but harmless.
  const accessibleRecipes = search.recipes.filter((r) => canViewRecipe(r, currentUserId))
  const categories = categoriesCatalog.list

  // Category selection and grouping need the categories. While they load, the list waits for them instead of
  // briefly showing everything as "Ohne Kategorie" or "Keine Treffer" (and paging through every page looking
  // for matches). When they failed, the list works without them: the selection is ignored (it stays in the
  // URL and applies again after a successful retry) and the grouped view shows a flat list.
  const categoriesFailed = categoriesCatalog.status === 'error'
  const awaitingCategories = categoriesCatalog.status === 'loading' && (state.categories.length > 0 || state.grouped)
  const categoryState = categoriesFailed ? { ...state, categories: [] } : state

  // Ingredient facet: prefer ingredients actually present on loaded recipes; when
  // those carry no ingredient data (REST previews), fall back to the full catalog
  // so the ingredient filter stays usable.
  const usedIngredientList = usedIngredients(accessibleRecipes, ingredients.byId)
  const ingredientCatalog = Object.values(ingredients.byId)
  const ingredientFallback =
    usedIngredientList.length > 0
      ? usedIngredientList
      : [...ingredientCatalog].sort((a, b) => a.name.localeCompare(b.name, 'de'))
  // Most used on the loaded recipes first (mockup). REST previews carry no sections, so there the ingredients keep
  // the alphabetical fallback. Tags sort themselves by name in the filter (variants side by side, #774).
  const ingredientOptions = byFrequency(ingredientFallback, accessibleRecipes, recipeIngredientIds, (i) => i.id)

  // The server (or the mock) applies tag/ingredient/duration/role/collab facets and
  // sorting. The client narrows the loaded set by category selection and free-text
  // search. Category stays client-side (driven by the mocked category catalog):
  // selecting one must HIDE non-matching recipes, not dump them into the grouped
  // view's "Ohne Kategorie" bucket.
  const visible = accessibleRecipes.filter(
    (r) => inSelectedCategory(r, categoryState.categories, categories) && matchesSearch(r, state.search),
  )

  return {
    search,
    accessibleRecipes,
    visible,
    categoriesCatalog,
    categoriesFailed,
    awaitingCategories,
    // The state as applied: without the category selection while the categories are missing.
    categoryState,
    filterBar: {
      categories,
      categoriesStatus: categoriesCatalog.status,
      tags: tags.list,
      tagsStatus: tags.status,
      onRetryTags: tags.retry,
      ingredients: ingredientOptions,
      ingredientsStatus: ingredients.status,
      onRetryIngredients: ingredients.retry,
      labelIngredients: ingredientCatalog,
    },
  }
}
