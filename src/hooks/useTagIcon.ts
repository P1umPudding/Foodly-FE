import { useEffect, useSyncExternalStore } from 'react'
import { loadTagIcon, peekTagIcon, subscribeTagIcons } from '../api/assets'
import type { Tag } from '../api/protocol'

// Icon URL for a tag, or null while loading / without an icon / when it can't be
// shown. Goes through assets.ts rather than foodly.*: the icon is a static file.
export function useTagIcon(tag: Tag): string | null {
  return useTagIconState(tag) ?? null
}

// Like useTagIcon, but tells loading (undefined) apart from no icon or a failed one (null): the list chips keep an
// empty square while the icon loads and fall back to the name once it fails (#686).
export function useTagIconState(tag: Tag): string | null | undefined {
  const { id, icon } = tag
  const src = useSyncExternalStore(subscribeTagIcons, () => peekTagIcon({ id, icon }))
  const pending = src === undefined

  useEffect(() => {
    if (pending) void loadTagIcon({ id, icon })
  }, [id, icon, pending])

  return src
}
