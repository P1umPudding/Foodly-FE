// „Tag einfügen“ over the keyboard on touch (#642): the bar shows only while a field that takes tags is focused and
// the keyboard is open, inserts at the field's caret and leaves the focus in the field.
import { useState } from 'react'
import { act, fireEvent, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { Input, TooltipProvider } from '@postxl/ui-components'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KeyboardBar } from './KeyboardBar'
import { TagTextField } from './TagTextField'
import { getOffsets, setOffsets } from './tagFieldDom'
import { setCoarsePointer, setViewport } from '../../test/viewport'
import { fieldText } from '../../test/tagField'
import { useTagInsertTarget } from '../../editor/tagInsertTarget'
import type { Tag } from '../../api/protocol'

vi.hoisted(() => vi.stubEnv('VITE_MOCK', '1'))
afterAll(() => vi.unstubAllEnvs())
vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => {
    const list: Tag[] = [
      { id: 'Vegan', svg: null },
      { id: 'Scharf', svg: null },
    ]
    return {
      byId: Object.fromEntries(list.map((t) => [t.id, t])),
      list,
      status: 'ready',
      add: (id: string) => ({ id, svg: null }),
    }
  },
}))

// A visual viewport the keyboard can shrink: 800 px of page, the keyboard takes `keyboard` of it.
const viewport = vi.hoisted(() => ({ keyboard: 0, listeners: new Set<() => void>() }))
function setKeyboard(px: number) {
  viewport.keyboard = px
  act(() => viewport.listeners.forEach((fn) => fn()))
}

beforeEach(() => {
  setViewport(360)
  setCoarsePointer(true)
  viewport.keyboard = 0
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, get: () => 800 })
  vi.stubGlobal('visualViewport', {
    get height() {
      return 800 - viewport.keyboard
    },
    offsetTop: 0,
    scale: 1,
    addEventListener: (_: string, fn: () => void) => viewport.listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => viewport.listeners.delete(fn),
  })
})
afterEach(() => {
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
  setCoarsePointer(false)
  vi.unstubAllGlobals()
})

function setup(initial = 'Mit Salat') {
  function Harness() {
    const [value, setValue] = useState(initial)
    return (
      <>
        <TagTextField aria-label="Schritt" multiline value={value} onValueChange={setValue} />
        <Input aria-label="Quelle" />
        <KeyboardBar />
      </>
    )
  }
  render(
    <TooltipProvider>
      <Harness />
    </TooltipProvider>,
  )
  return { field: screen.getByRole('textbox', { name: 'Schritt' }) }
}
const bar = () => screen.queryByRole('toolbar', { name: 'Eingabehilfen' })

describe('KeyboardBar', () => {
  it('shows only while a tag field is focused and the keyboard is open', async () => {
    const { field } = setup()
    expect(bar()).toBeNull()

    act(() => field.focus())
    // Focused, but no keyboard (e.g. a hardware keyboard): no bar.
    expect(bar()).toBeNull()
    setKeyboard(300)
    expect(bar()).toBeTruthy()

    // A field without tags never registers.
    act(() => screen.getByRole('textbox', { name: 'Quelle' }).focus())
    expect(bar()).toBeNull()

    act(() => field.focus())
    expect(bar()).toBeTruthy()
    setKeyboard(0)
    expect(bar()).toBeNull()
    setKeyboard(300)
    act(() => field.blur())
    expect(bar()).toBeNull()
  })

  it('a browser bar collapsing is no keyboard', () => {
    const { field } = setup()
    act(() => field.focus())
    setKeyboard(60)
    expect(bar()).toBeNull()
  })

  it('„Tag einfügen“ inserts at the caret; a tap on the bar keeps the focus, after the insert it is back in the field', async () => {
    const { field } = setup()
    act(() => field.focus())
    setOffsets(field, 4, 4)
    fireEvent(document, new Event('selectionchange'))
    fireEvent.keyUp(field, { key: 'ArrowRight' })
    setKeyboard(300)

    const button = within(bar()!).getByRole('button', { name: 'Tag einfügen' })
    // pointerdown is cancelled, so the field keeps the focus and the keyboard stays.
    expect(fireEvent.pointerDown(button)).toBe(false)
    fireEvent.click(button)

    const panel = await screen.findByRole('dialog', { name: 'Tag einfügen' })
    fireEvent.click(within(panel).getByRole('option', { name: 'Vegan' }))

    expect(fieldText(field)).toBe('Mit {Vegan}Salat')
    await waitFor(() => expect(document.activeElement).toBe(field))
  })

  // #687: the focus event tracks the browser's own caret (still where the field was left, before the new token), so the
  // refocus has to take the caret it wants from before it focuses. Driven through the registered target, as the bar's
  // panel does when it closes.
  it.each([
    ['in the middle', 'Mit Salat', 4, 'Mit {Vegan}Salat', 11],
    ['at the end', 'Mit ', 4, 'Mit {Vegan}', 11],
    ['in an empty field', '', 0, '{Vegan}', 7],
  ])('puts the caret behind the new token (%s)', async (_, initial, at, text, caretAt) => {
    let target: ReturnType<typeof useTagInsertTarget> = null
    function Probe() {
      target = useTagInsertTarget()
      return null
    }
    function Harness() {
      const [value, setValue] = useState(initial)
      return (
        <>
          <TagTextField aria-label="Schritt" multiline value={value} onValueChange={setValue} />
          <Probe />
        </>
      )
    }
    render(
      <TooltipProvider>
        <Harness />
      </TooltipProvider>,
    )
    const field = screen.getByRole('textbox', { name: 'Schritt' })
    act(() => field.focus())
    setOffsets(field, at, at)
    fireEvent(document, new Event('selectionchange'))
    const held = target!
    expect(held).toBeTruthy()

    // The panel has the focus; a browser's focus() puts the caret back where the field was left.
    act(() => field.blur())
    const focus = field.focus.bind(field)
    field.focus = () => {
      setOffsets(field, at, at)
      focus()
    }
    act(() => {
      held.insert('Vegan')
    })
    expect(fieldText(field)).toBe(text)
    act(() => {
      held.refocus()
    })

    expect(document.activeElement).toBe(field)
    expect(getOffsets(field)).toEqual({ start: caretAt, end: caretAt })
  })

  it('the panel takes taps (its search gets the focus); closed without a pick, the focus is back in the field', async () => {
    const { field } = setup()
    act(() => field.focus())
    setKeyboard(300)
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Tag einfügen' }))
    const panel = await screen.findByRole('dialog', { name: 'Tag einfügen' })

    const search = within(panel).getByRole('combobox', { name: 'Tag suchen' })
    expect(fireEvent.pointerDown(search)).toBe(true)
    fireEvent.keyDown(search, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(field))
  })

  it('also when the page shrinks for the keyboard instead of being overlaid (Android WebView)', () => {
    const { field } = setup()
    act(() => field.focus())
    expect(bar()).toBeNull()

    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 })
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(bar()).toBeTruthy()

    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(bar()).toBeNull()
  })

  it('in a dialog (ingredient sheet) the field keeps its own button and the bar stays away', () => {
    render(
      <TooltipProvider>
        <div role="dialog" aria-label="Zutat">
          <TagTextField aria-label="Zusatz" value="" onValueChange={vi.fn()} />
        </div>
        <KeyboardBar />
      </TooltipProvider>,
    )
    act(() => screen.getByRole('textbox', { name: 'Zusatz' }).focus())
    setKeyboard(300)

    expect(screen.getByRole('button', { name: 'Tag einfügen' })).toBeTruthy()
    expect(bar()).toBeNull()
  })

  it('touch: no „Tag einfügen“ button in the field any more', () => {
    const { field } = setup()
    act(() => field.focus())
    expect(screen.queryByRole('button', { name: 'Tag einfügen' })).toBeNull()
  })

  it('mouse: the button stays in the field, filled and with the tag icon, and works as before', async () => {
    setCoarsePointer(false)
    setViewport(1200)
    const { field } = setup()
    act(() => field.focus())
    setOffsets(field, 4, 4)
    fireEvent(document, new Event('selectionchange'))
    fireEvent.keyUp(field, { key: 'ArrowRight' })

    const button = screen.getByRole('button', { name: 'Tag einfügen' })
    expect(button.className).toContain('bg-muted')
    expect(button.className).toContain('rounded-md')
    expect(button.querySelector('svg.lucide-tag')).toBeTruthy()
    expect(bar()).toBeNull()

    fireEvent.click(button)
    const panel = await screen.findByRole('dialog', { name: 'Tag einfügen' })
    fireEvent.click(within(panel).getByRole('option', { name: 'Vegan' }))
    expect(fieldText(field)).toBe('Mit {Vegan}Salat')
  })

  it('floats at the right over the keyboard: no full-width bar, a 40 px button with border and shadow (#760)', () => {
    const { field } = setup()
    act(() => field.focus())
    setKeyboard(300)
    const toolbar = bar()!
    for (const gone of ['inset-x-0', 'border-t', 'bg-background', 'h-11'])
      expect(toolbar.className.split(/\s+/)).not.toContain(gone)
    expect(toolbar.className).toContain('right-[calc(0.5rem+env(safe-area-inset-right))]')
    expect(toolbar.className).toContain('bottom-[calc(var(--vv-inset,0px)+0.5rem)]')
    expect(toolbar.className).toContain('justify-end')
    const button = within(toolbar).getByRole('button', { name: 'Tag einfügen' })
    expect(button.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['h-10', 'border', 'shadow-md', 'bg-background', 'dark:bg-background']),
    )
  })

  it('keeps every field in use clear of the floating button, also one that does not grow (#760)', async () => {
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    try {
      const { field } = setup()
      act(() => field.focus())
      // A hardware keyboard: no button floats, so the field keeps its place.
      expect(field.className).not.toContain('scroll-mb')
      setKeyboard(300)
      expect(field.className).toContain('touch:scroll-mb-[calc(var(--vv-inset,0px)+3.5rem)]')
      expect(field.parentElement!.style.getPropertyValue('--vv-inset')).toBe('300px')
      // The keyboard opening scrolls it into view, with the keyboard's height as margin.
      await vi.waitFor(() => expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' }))
      act(() => field.blur())
      expect(field.className).not.toContain('scroll-mb')
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('keeps no extra margin on a disabled field or with a fine pointer (#760)', () => {
    function Disabled() {
      return <TagTextField aria-label="Gesperrt" value="Salat" onValueChange={() => {}} disabled />
    }
    render(
      <TooltipProvider>
        <Disabled />
        <KeyboardBar />
      </TooltipProvider>,
    )
    const locked = screen.getByRole('textbox', { name: 'Gesperrt' })
    act(() => locked.focus())
    setKeyboard(300)
    expect(locked.className).not.toContain('scroll-mb')
    cleanup()

    setCoarsePointer(false)
    setViewport(1200)
    setKeyboard(0)
    const { field } = setup()
    act(() => field.focus())
    setKeyboard(300)
    expect(field.className).not.toContain('scroll-mb')
  })
})
