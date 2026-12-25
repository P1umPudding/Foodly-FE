import { useCallback, useState } from 'react'
import { useRequest } from '../../hooks/useRequest'

export type Links<L> = {
  status: 'loading' | 'ready' | 'error'
  list: L[]
  reload: () => void
  add: (link: L) => void
  drop: (id: number) => void
}

// The active links of one kind: what the server listed, with those made or taken back here on top. `enabled` false: the
// user may not see them, so they are not asked for.
export function useLinks<L extends { id: number }>(
  load: () => Promise<L[]>,
  deps: unknown[],
  enabled = true,
): Links<L> {
  const loaded = useRequest(() => (enabled ? load() : Promise.resolve([])), [enabled, ...deps])
  const [added, setAdded] = useState<L[]>([])
  const [dropped, setDropped] = useState<number[]>([])
  const add = useCallback((link: L) => setAdded((before) => [link, ...before]), [])
  const drop = useCallback((id: number) => setDropped((before) => [...before, id]), [])
  const list = [...added, ...(loaded.data ?? []).filter((l) => !added.some((a) => a.id === l.id))].filter(
    (l) => !dropped.includes(l.id),
  )
  return { status: loaded.status, list, reload: loaded.reload, add, drop }
}
