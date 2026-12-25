// The one way to write categories: calls foodly.* and updates the catalog afterwards, so the sidebar, filters and
// groups follow without a reload. Errors are rethrown for the caller to show.
import { useMemo } from 'react'
import { foodly } from '../api'
import { ApiError } from '../api/http'
import { applyCategoryOp } from '../api/offline/queue'
import { useCategoryWriter } from './CatalogProvider'
import type { CategoryInput, RecipeId, UserCategory, UserCategoryId, UserId } from '../api/protocol'

export function useCategoryActions() {
  const writer = useCategoryWriter()

  return useMemo(() => {
    // Not loaded yet (or failed): the write landed, so load the list instead of patching an incomplete one.
    const afterWrite = (change: (list: UserCategory[]) => UserCategory[]): boolean => {
      const patched = writer.patch(change)
      if (!patched) writer.refresh()
      return patched
    }
    // An id the list doesn't know (e.g. created in another tab) means the list is outdated: load it.
    const replace = (category: UserCategory) => {
      let known = false
      const patched = afterWrite((list) =>
        list.map((c) => {
          if (c.id !== category.id) return c
          known = true
          return category
        }),
      )
      if (patched && !known) writer.refresh()
      return category
    }

    // The role changed or the category is gone: the list still shows it as it was.
    const orOutdated = <T>(write: Promise<T>): Promise<T> =>
      write.catch((e: unknown) => {
        if (e instanceof ApiError && (e.status === 403 || e.status === 404)) writer.refresh()
        throw e
      })

    return {
      create: async (input: CategoryInput): Promise<UserCategory> => {
        const created = await foodly.createCategory(input)
        // A load answered after the POST may already hold it.
        afterWrite((list) =>
          list.some((c) => c.id === created.id)
            ? list.map((c) => (c.id === created.id ? created : c))
            : [...list, created],
        )
        return created
      },
      update: async (id: UserCategoryId, input: CategoryInput): Promise<UserCategory> =>
        replace(await foodly.updateCategory(id, input)),
      remove: async (id: UserCategoryId): Promise<void> => {
        await foodly.deleteCategory(id)
        afterWrite((list) => list.filter((c) => c.id !== id))
      },
      // `stays`: the user is also in it through a group, so only the server knows what is left to them.
      leave: async (id: UserCategoryId, { stays }: { stays: boolean }): Promise<void> => {
        await foodly.leaveCategory(id)
        if (!stays) afterWrite((list) => list.filter((c) => c.id !== id))
        // Also when it is gone: the copy kept on the device still holds it.
        writer.refresh()
      },
      addRecipe: async (id: UserCategoryId, recipeId: RecipeId): Promise<UserCategory> =>
        replace(await orOutdated(foodly.addToCategory(id, recipeId))),
      removeRecipe: async (id: UserCategoryId, recipeId: RecipeId): Promise<void> => {
        await orOutdated(foodly.removeFromCategory(id, recipeId))
        afterWrite((list) =>
          applyCategoryOp(list, { kind: 'categoryRecipe', categoryId: id, recipeId, add: false, categoryName: '' }),
        )
      },
      // The caller stays in it as an editor.
      transfer: async (id: UserCategoryId, to: UserId): Promise<UserCategory> => {
        const mine = replace(await orOutdated(foodly.transferCategory(id, to)))
        // Also for the copy kept on the device.
        writer.refresh()
        return mine
      },
      reorder: writer.reorder,
      // After a write that doesn't answer with the category (who it is shared with).
      refresh: writer.refresh,
    }
  }, [writer])
}
