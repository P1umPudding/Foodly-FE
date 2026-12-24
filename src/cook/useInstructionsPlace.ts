// Where „Ganze Anleitung“ is scrolled to (#894): it opens at the step cook mode was on, knows the step at the top for
// the way back, and keeps that step in place when the text size or the layout changes.
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

const GAP = 16

// `own`: the instructions scroll in their own area (beside the ingredient column); otherwise the page scrolls, below
// the sticky header. `layout`: changes whenever the steps get a new size.
export function useInstructionsPlace({
  active,
  own,
  layout,
  headerRef,
  areaRef,
}: {
  active: boolean
  own: boolean
  layout: unknown
  headerRef: RefObject<HTMLElement | null>
  areaRef: RefObject<HTMLElement | null>
}) {
  // The step at the top and its distance to the area's top edge; `offset` null: not scrolled there yet. Null: the start.
  const place = useRef<{ index: number; offset: number | null } | null>(null)
  // The position the last jump ended at: near the end the area can't scroll far enough to bring the step to its top,
  // so as long as nobody scrolls, the step jumped to counts, not the one above it.
  const jumpedTo = useRef<number | null>(null)

  useLayoutEffect(() => {
    const area = areaRef.current
    if (!active || !area || !place.current) return
    const { index, offset } = place.current
    const step = stepsOf(area)[index]
    if (!step) return
    const edge = edgeOf(area, headerRef.current, own)
    const top = step.getBoundingClientRect().top
    if (offset !== null) scrollBy(area, own, top - edge - offset)
    else {
      // With its section's heading and ingredients, unless those would push the step itself down too far.
      const section = step.closest('[data-section]')
      const first = section?.querySelector('[data-step]') === step
      const lead = first ? (index === 0 ? area.getBoundingClientRect().top : section.getBoundingClientRect().top) : top
      const near = top - lead < window.innerHeight / 3
      scrollBy(area, own, (near ? lead : top) - edge - (near && index === 0 ? 0 : GAP))
      place.current = { index, offset: step.getBoundingClientRect().top - edge }
    }
    jumpedTo.current = scrolled(area, own)
  }, [active, own, layout, areaRef, headerRef])

  useEffect(() => {
    const area = areaRef.current
    if (!active || !area) return
    const onScroll = () => {
      if (jumpedTo.current !== null && Math.abs(scrolled(area, own) - jumpedTo.current) < 2) return
      jumpedTo.current = null
      const edge = edgeOf(area, headerRef.current, own)
      const steps = stepsOf(area)
      const index = steps.findIndex((s) => s.getBoundingClientRect().bottom > edge + GAP / 2)
      // Past the last step („Fertig“): still the last one.
      const at = index === -1 ? steps.length - 1 : index
      place.current = { index: at, offset: steps[at].getBoundingClientRect().top - edge }
    }
    const target = own ? area : window
    target.addEventListener('scroll', onScroll, { passive: true })
    return () => target.removeEventListener('scroll', onScroll)
  }, [active, own, areaRef, headerRef])

  // Call before the view switches; the jump itself follows once the steps are there.
  const startAt = useCallback((index: number) => {
    place.current = { index, offset: null }
  }, [])
  const topStep = useCallback(() => place.current?.index ?? 0, [])
  // Back to one step: it starts at its top, not where the whole instructions were scrolled to.
  const toTop = useCallback(() => {
    if (areaRef.current) scrollBy(areaRef.current, own, -scrolled(areaRef.current, own))
  }, [own, areaRef])
  return { startAt, topStep, toTop }
}

const stepsOf = (area: HTMLElement) => [...area.querySelectorAll<HTMLElement>('[data-step]')]

const scrolled = (area: HTMLElement, own: boolean) => (own ? area.scrollTop : window.scrollY)

function scrollBy(area: HTMLElement, own: boolean, delta: number) {
  if (delta === 0) return
  if (own) area.scrollTop += delta
  // 'instant' beats html's smooth scroll-behavior.
  else window.scrollBy({ top: delta, behavior: 'instant' })
}

const edgeOf = (area: HTMLElement, header: HTMLElement | null, own: boolean) =>
  own ? area.getBoundingClientRect().top : (header?.getBoundingClientRect().bottom ?? 0)
