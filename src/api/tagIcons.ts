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

// Every word of the query in the keywords (en + de, the names included; also as part of a word: „apfel“ finds
// „Apfelkuchen“). Ranked by the name: the query as the whole name, as one of its words, at its start, at the start of
// one of its words; then a keyword starting with it; then the rest. Ties keep the index order.
export function matchIcons(index: IconSearchEntry[], query: string): IconSearchEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const q = words.join(' ')
  const rank = (e: IconSearchEntry) => {
    const name = e.l.toLowerCase()
    if (name === q) return 0
    const parts = name.split(/[\s-]+/)
    if (parts.includes(q)) return 1
    if (name.startsWith(q)) return 2
    if (parts.some((p) => p.startsWith(q))) return 3
    if (e.k.split(' ').some((k) => k.startsWith(words[0]))) return 4
    return 5
  }
  const hits: { e: IconSearchEntry; r: number; i: number }[] = []
  index.forEach((e, i) => {
    if (words.every((w) => e.k.includes(w))) hits.push({ e, r: rank(e), i })
  })
  return hits.sort((a, b) => a.r - b.r || a.i - b.i).map((h) => h.e)
}

// Tests only: the module keeps its loads for the session.
export function resetIconCatalog(): void {
  manifest = null
  search = null
  categories.clear()
}
