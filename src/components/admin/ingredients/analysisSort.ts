// Sorting of the ingredient analysis (#706/#707): the column and direction live in the URL (`sort`, `dir`). The default
// (recipes, most first) leaves both out; a column's own direction (numbers most first, text A–Z) leaves out `dir`.
import { useSearchParams } from 'react-router'

export type SortDir = 'asc' | 'desc'

export type SortColumn<R> = {
  key: string
  label: string
  // numbers start most first, text A–Z
  numeric: boolean
  compare: (a: R, b: R) => number
  // rows without a value (a text's unit) go last in both directions
  missing?: (row: R) => boolean
}

export const DEFAULT_SORT = 'recipes'

const naturalDir = (numeric: boolean): SortDir => (numeric ? 'desc' : 'asc')

export const byText = (a: string, b: string) => a.localeCompare(b, 'de', { sensitivity: 'base' })

export function sortRows<R>(
  rows: readonly R[],
  column: SortColumn<R>,
  dir: SortDir,
  tieBreak: (a: R, b: R) => number,
): R[] {
  const sign = dir === 'asc' ? 1 : -1
  const missing = column.missing ?? (() => false)
  return [...rows].sort(
    (a, b) => Number(missing(a)) - Number(missing(b)) || sign * column.compare(a, b) || tieBreak(a, b),
  )
}

export function useAnalysisSort<R>(columns: readonly SortColumn<R>[]) {
  const [params, setParams] = useSearchParams()
  const fallback = columns.find((c) => c.key === DEFAULT_SORT) ?? columns[0]
  const column = columns.find((c) => c.key === params.get('sort')) ?? fallback
  const rawDir = params.get('dir')
  const dir: SortDir = rawDir === 'asc' || rawDir === 'desc' ? rawDir : naturalDir(column.numeric)

  const setSort = (key: string, nextDir?: SortDir) => {
    const next = columns.find((c) => c.key === key) ?? fallback
    // A click on the current column turns it round; another column starts in its own direction.
    const d = nextDir ?? (next.key === column.key ? (dir === 'asc' ? 'desc' : 'asc') : naturalDir(next.numeric))
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev)
        if (next.key === fallback.key) out.delete('sort')
        else out.set('sort', next.key)
        if (d === naturalDir(next.numeric)) out.delete('dir')
        else out.set('dir', d)
        return out
      },
      { replace: true },
    )
  }

  return { column, dir, setSort }
}
