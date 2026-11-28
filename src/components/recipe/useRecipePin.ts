import { useEffect, useState } from 'react'
import { foodly } from '../../api'
import type { Recipe } from '../../api/protocol'

// „Offline behalten“: the pin keeps a recipe in the offline cache however long ago it was opened.
export function useRecipePin(recipe: Recipe | null) {
  const id = recipe?.id ?? null
  const [pinned, setPinnedState] = useState<{ id: number; pinned: boolean } | null>(null)
  useEffect(() => {
    if (id === null) return
    let live = true
    void foodly.offline.isPinned(id).then((p) => live && setPinnedState({ id, pinned: p }))
    return () => {
      live = false
    }
  }, [id])
  const setPinned = (next: boolean) => {
    if (!recipe) return
    setPinnedState({ id: recipe.id, pinned: next })
    void foodly.offline.setPinned(recipe, next).catch(() => setPinnedState({ id: recipe.id, pinned: !next }))
  }
  return [pinned !== null && pinned.id === id && pinned.pinned, setPinned] as const
}
