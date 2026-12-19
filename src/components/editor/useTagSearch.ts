// The server's tag hits for what is typed (#700): all tags of all users, at most 10, asked ~150 ms after the last
// keystroke. Only the answer to the latest query is taken; until it arrives the previous hits that still match stay,
// so the list doesn't flicker while typing on. Offline, or when the search fails, there are none: the callers have
// their local list.
import { useEffect, useState } from 'react'
import { foodly } from '../../api'
import { normalizeTagName, tagKey, tagName } from '../../api/tags'
import type { Tag } from '../../api/protocol'

export const TAG_SEARCH_DELAY_MS = 150
export const TAG_SEARCH_LIMIT = 10

export function useTagSearch(query: string, enabled = true): Tag[] {
  const q = enabled ? normalizeTagName(query) : ''
  const [hits, setHits] = useState<Tag[]>([])

  useEffect(() => {
    if (q === '') return
    let current = true
    const timer = setTimeout(() => {
      foodly
        .searchTags(q, TAG_SEARCH_LIMIT)
        .then((found) => {
          if (current) setHits(found)
        })
        .catch(() => {
          if (current) setHits([])
        })
    }, TAG_SEARCH_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [q])

  const key = tagKey(q)
  return key === '' ? [] : hits.filter((t) => tagKey(tagName(t)).includes(key))
}
