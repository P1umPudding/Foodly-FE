// Search and filters answer the same without network, also for recipes that come through a shared category (#877): the
// mock server's answers against the ones from the device's store.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearOfflineStore } from './offline/db'
import type { RecipeSearchQuery } from './protocol'

let online = true
let api: typeof import('./index')

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  localStorage.setItem('foodly.offline.settings', JSON.stringify({ enabled: true }))
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  api = await import('./index')
  await api.bootstrap()
})
afterEach(async () => {
  await api.settleOfflineWrites()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  localStorage.clear()
})

const byName = { field: 'name', order: 'asc' } as const
const QUERIES: RecipeSearchQuery[] = [
  { sort: byName },
  ...(['owner', 'editor', 'viewer'] as const).map((role) => ({ sort: byName, filters: { accessRights: [role] } })),
  ...(['private', 'shared', 'collaborative'] as const).map((state) => ({
    sort: byName,
    filters: { shareStates: [state] },
  })),
  // „Für Gäste“: own, shared, with a recipe only its owner sees there.
  { sort: byName, filters: { categories: [7] } },
  { sort: byName, filters: { tags: ['Salat'] } },
  // „Läuferküche“: someone else's (#878).
  { sort: byName, filters: { categories: [6] } },
]
const answers = async () => {
  const ids: number[][] = []
  for (const query of QUERIES) ids.push((await api.foodly.searchRecipes(query, 1)).items.map((r) => r.id))
  return ids
}

it('answers search and filters offline as online', { timeout: 20_000 }, async () => {
  await api.foodly.listCategories()
  const live = await answers()
  await Promise.all(live[0].map((id) => api.foodly.getRecipe(id)))
  await api.settleOfflineWrites()

  online = false
  expect(await answers()).toEqual(live)
  // Not vacuous: the shared recipes are among the answers.
  expect(live[0]).toEqual(expect.arrayContaining([15, 16]))
  expect(live[2]).toContain(15)
  expect(live[3]).toContain(16)
  expect(live[7]).toEqual(expect.arrayContaining([10, 15]))
  expect(live[9]).toEqual([16])
})
