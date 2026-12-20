// The symbol catalogue of the icon picker (#769, spec „Icon-Assets (FE)“): static files of the icon build under
// tag-icons/ (scripts/build-tag-icons.mjs), same origin, no bearer. manifest.json names the categories in picker order
// (D2) and their content-hashed indexes; each index loads only when its section is wanted. A failed load is forgotten,
// so a retry fetches again.
import { tagIconFileUrl } from './assets'

export type IconCategory = { id: string; label: string; count: number; index: string }
export type IconEntry = { ref: string; label: string; labelDe?: string; sub?: string }
type Manifest = { set: string; categories: IconCategory[]; search: string; licenses: string }

let manifest: Promise<Manifest> | null = null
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

// Tests only: the module keeps its loads for the session.
export function resetIconCatalog(): void {
  manifest = null
  categories.clear()
}
