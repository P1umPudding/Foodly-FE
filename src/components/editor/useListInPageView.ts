// Phones: a suggestion list that opens below its field on the page would run under the screen's edge or the on-screen
// keyboard, and with it its last row („mit Symbol …“, #964). While `on`, the page scrolls far enough to show the whole
// list, but never the field out of sight; again for each `query`, when the list grows (`count`: the server's hits come
// later, #700) and when the keyboard opens. Lists inside a scrolling sheet have `bringIntoView` (SuggestInput)
// instead. Desktop leaves the page alone.
import { useLayoutEffect, type RefObject } from 'react'
import { useIsDesktop } from '../../hooks/useIsDesktop'
import { visualViewportInset } from '../../hooks/useVisualViewportInset'
import { scrollParent } from './SuggestInput'

const GAP = 8

function reveal(list: HTMLElement, field: HTMLElement) {
  const html = document.documentElement
  // The root's scroll-padding: the site header above, the shell's bars below.
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(html)
  const covered = Math.max(visualViewportInset(), parseFloat(scrollPaddingBottom) || 0)
  const below = list.getBoundingClientRect().bottom + GAP - (html.clientHeight - covered)
  // iOS may have moved the visible part down to the field (offsetTop).
  const top = Math.max(parseFloat(scrollPaddingTop) || 0, window.visualViewport?.offsetTop ?? 0)
  const room = field.getBoundingClientRect().top - top
  const by = Math.min(below, room)
  // 'instant': html's `scroll-behavior: smooth` would still be moving at the next key.
  if (by > 0) window.scrollBy({ top: by, behavior: 'instant' })
}

export function useListInPageView(
  on: boolean,
  listRef: RefObject<HTMLElement>,
  fieldRef: RefObject<HTMLElement>,
  query: string,
  count: number,
) {
  const isDesktop = useIsDesktop()
  useLayoutEffect(() => {
    if (!on || isDesktop) return
    const show = () => {
      const list = listRef.current
      const field = fieldRef.current
      if (!list || !field || field.closest('[role="dialog"]') || scrollParent(field)) return
      reveal(list, field)
    }
    show()
    // The keyboard fires many resizes while it slides in: once per frame.
    const vv = window.visualViewport
    let frame = 0
    const onResize = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(show)
    }
    vv?.addEventListener('resize', onResize)
    return () => {
      vv?.removeEventListener('resize', onResize)
      cancelAnimationFrame(frame)
    }
  }, [on, isDesktop, query, count, listRef, fieldRef])
}
