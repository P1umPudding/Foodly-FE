// The recipes behind the planner's entries, for the day's nutrition (#777): each id is fetched at most once per planner
// view (the provider's lifetime), however many days and entries name it.
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { foodly } from '../api'
import type { RecipeId } from '../api/protocol'
import type { DayRecipe } from '../nutrition/day'

type Store = {
  get: (id: RecipeId) => DayRecipe
  load: (ids: RecipeId[]) => void
  subscribe: (listener: () => void) => () => void
  version: () => number
}

function createStore(): Store {
  const recipes = new Map<RecipeId, DayRecipe>()
  const listeners = new Set<() => void>()
  let version = 0
  const set = (id: RecipeId, value: DayRecipe) => {
    recipes.set(id, value)
    version++
    for (const l of listeners) l()
  }
  return {
    get: (id) => recipes.get(id) ?? { status: 'loading' },
    load: (ids) => {
      for (const id of ids) {
        if (recipes.has(id)) continue
        recipes.set(id, { status: 'loading' })
        foodly.getRecipe(id).then(
          (recipe) => set(id, { status: 'ready', recipe }),
          () => set(id, { status: 'error' }),
        )
      }
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    version: () => version,
  }
}

const PlanRecipesContext = createContext<Store | null>(null)

export function PlanRecipesProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createStore)
  return <PlanRecipesContext.Provider value={store}>{children}</PlanRecipesContext.Provider>
}

// `ids` are fetched once `enabled` (the day is on screen or opened); until then and while in flight they read as
// loading. Outside a provider each caller keeps its own cache.
export function usePlanRecipes(ids: RecipeId[], enabled: boolean): (id: RecipeId) => DayRecipe {
  const shared = useContext(PlanRecipesContext)
  const [own] = useState(createStore)
  const store = shared ?? own
  useSyncExternalStore(store.subscribe, store.version)
  const key = ids.join(',')
  useEffect(() => {
    if (enabled && key) store.load(key.split(',').map(Number))
  }, [enabled, key, store])
  return store.get
}
