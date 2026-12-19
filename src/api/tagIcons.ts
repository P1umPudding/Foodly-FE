// The symbol catalogue of the icon picker (#769, spec „Icon-Assets (FE)“): static files of the icon build under
// tag-icons/ (scripts/build-tag-icons.mjs), same origin, no bearer. manifest.json names the categories in picker order
// (D2) and their content-hashed indexes; each index loads only when its section is wanted. A failed load is forgotten,
// so a retry fetches again.
import { tagIconFileUrl } from './assets'

export type IconCategory = { id: string; label: string; count: number; index: string }
export type IconEntry = { ref: string; label: string; labelDe?: string; sub?: string }
// One symbol of the search index: its ref, the name to show and the keywords (en + de, lower case) it is found by.
export type IconSearchEntry = { ref: string; l: string; k: string }
type Manifest = { set: string; categories: IconCategory[]; search: string; licenses: string }

let manifest: Promise<Manifest> | null = null
let search: Promise<IconSearchEntry[]> | null = null
const categories = new Map<string, Promise<IconEntry[]>>()

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(tagIconFileUrl(path))
  if (!response.ok) throw new Error(`tag-icons/${path}: ${response.status}`)
  return (await response.json()) as T
}

function remembered<T>(load: Promise<T>, forget: () => void): Promise<T> {
  load.catch(forget)
  return load
}

function loadManifest(): Promise<Manifest> {
  manifest ??= remembered(getJson<Manifest>('manifest.json'), () => (manifest = null))
  return manifest
}

// The picker sections, without empty ones (the build writes no index for those).
export async function loadIconCategories(): Promise<IconCategory[]> {
  return (await loadManifest()).categories.filter((c) => c.count > 0)
}

export function loadIconCategory(id: string): Promise<IconEntry[]> {
  let load = categories.get(id)
  if (!load) {
    load = remembered(
      loadManifest().then((m) => {
        const category = m.categories.find((c) => c.id === id)
        if (!category) throw new Error(`no icon category ${id}`)
        return getJson<IconEntry[]>(category.index)
      }),
      () => categories.delete(id),
    )
    categories.set(id, load)
  }
  return load
}

// The search index over all sections (#770), loaded on the first search.
export function loadIconSearch(): Promise<IconSearchEntry[]> {
  search ??= remembered(
    loadManifest().then((m) => getJson<IconSearchEntry[]>(m.search)),
    () => (search = null),
  )
  return search
}

// Every word of the query in the keywords (in any order, also as part of a word: „apfel“ finds „Apfelkuchen“); hits
// whose name starts with the query first, then in index order.
export function matchIcons(index: IconSearchEntry[], query: string): IconSearchEntry[] {
  const q = query.trim().toLowerCase()
  const words = q.split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const hits = index.filter((e) => words.every((w) => e.k.includes(w) || e.l.toLowerCase().includes(w)))
  const leading = (e: IconSearchEntry) => (e.l.toLowerCase().startsWith(q) ? 0 : 1)
  return hits
    .map((e, i) => ({ e, i }))
    .sort((a, b) => leading(a.e) - leading(b.e) || a.i - b.i)
    .map(({ e }) => e)
}

// Tests only: the module keeps its loads for the session.
export function resetIconCatalog(): void {
  manifest = null
  search = null
  categories.clear()
}
