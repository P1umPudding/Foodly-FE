// One step up (-1) or down (1) in an ordered id list. At the edge, or for an id the list doesn't know, the order stays.
export function moveCategory<T>(ids: readonly T[], id: T, delta: -1 | 1): T[] {
  const from = ids.indexOf(id)
  const to = from + delta
  const next = [...ids]
  if (from < 0 || to < 0 || to >= ids.length) return next
  ;[next[from], next[to]] = [next[to], next[from]]
  return next
}

// To index `to` of the resulting list (clamped). An id the list doesn't know leaves the order as it is.
export function moveCategoryTo<T>(ids: readonly T[], id: T, to: number): T[] {
  const from = ids.indexOf(id)
  if (from < 0) return [...ids]
  const next = ids.filter((_, k) => k !== from)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, id)
  return next
}

// Where a dragged row lands: after every other row whose midpoint (measured when the drag started) is above `y`.
export function dropIndex(midpoints: readonly number[], from: number, y: number): number {
  return midpoints.filter((mid, k) => k !== from && mid < y).length
}
