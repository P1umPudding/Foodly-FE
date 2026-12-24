import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BottomSheet, BottomSheetRoot, type BottomSheetProps } from './BottomSheet'
import { stubSwiping, swipe } from '../test/swipe'

function renderSheet({
  onOpenChange,
  modal,
  handleOnly,
  children = <p>Inhalt</p>,
  ...props
}: Partial<BottomSheetProps> & { onOpenChange?: (open: boolean) => void; modal?: boolean; handleOnly?: boolean } = {}) {
  render(
    <BottomSheetRoot open onOpenChange={onOpenChange} modal={modal} handleOnly={handleOnly}>
      <BottomSheet title="Titel" description="Beschreibung" {...props}>
        {children}
      </BottomSheet>
    </BottomSheetRoot>,
  )
  return screen.getByRole('dialog', { name: 'Titel', description: 'Beschreibung' })
}

describe('BottomSheet', () => {
  it('puts the title left-aligned and the ✕ in one header row', () => {
    const sheet = renderSheet()
    const title = within(sheet).getByRole('heading', { name: 'Titel' })
    const close = within(sheet).getByRole('button', { name: 'Schließen' })
    expect(title.closest('.text-center')).toBeNull()
    expect(title.className).toContain('text-left')
    expect(title.parentElement?.contains(close)).toBe(true)
    expect(close.className).not.toContain('absolute')
  })

  // The lib's SheetTitle brings text-lg/font-semibold; ours must win the merge.
  it('sets the title at 16/650', () => {
    const title = within(renderSheet()).getByRole('heading', { name: 'Titel' })
    expect(title.className).toContain('text-[16px]')
    expect(title.className).toContain('font-[650]')
    expect(title.className).not.toContain('text-lg')
    expect(title.className).not.toContain('font-semibold')
  })

  it('shows no ✕, but keeps „Schließen“ for screen readers and the keyboard', () => {
    const close = within(renderSheet()).getByRole('button', { name: 'Schließen' })
    expect(close.className.split(' ')).toEqual(expect.arrayContaining(['sr-only', 'focus-visible:not-sr-only']))
  })

  it('shows the ✕ with showClose, 30 px, 40 px on touch', () => {
    const close = within(renderSheet({ showClose: true })).getByRole('button', { name: 'Schließen' })
    expect(close.className).not.toContain('sr-only')
    expect(close.className.split(' ')).toEqual(expect.arrayContaining(['size-7.5', 'touch:size-10']))
  })

  it('takes the focus itself on opening, not „Schließen“ or a field', () => {
    const sheet = renderSheet({ children: <input aria-label="Feld" /> })
    expect(document.activeElement).toBe(sheet)
  })

  // A long word (a category name) must wrap, not push the ✕ out of the row.
  it('gives the title the wrap classes', () => {
    const title = within(renderSheet()).getByRole('heading', { name: 'Titel' })
    expect(title.className.split(' ')).toEqual(expect.arrayContaining(['min-w-0', 'break-words']))
  })

  it('closes from "Schließen"', () => {
    const onOpenChange = vi.fn()
    const sheet = renderSheet({ onOpenChange })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Schließen' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('wraps the content in a scroll region by default', () => {
    renderSheet()
    expect(screen.getByText('Inhalt').parentElement?.className).toContain('overflow-y-auto')
  })

  it('leaves the layout to the caller without scroll', () => {
    const sheet = renderSheet({ scroll: false })
    expect(screen.getByText('Inhalt').parentElement).toBe(sheet)
  })

  // #220: dvh, not vh (iOS's vh is the largest viewport); the keyboard inset lifts the footer and caps the height.
  it('keeps its footer and head clear of the keyboard and the home indicator', () => {
    const classes = renderSheet().className.split(' ')
    expect(classes).toContain('bottom-[var(--vv-inset,0px)]')
    expect(classes).not.toContain('bottom-0')
    expect(classes).toContain('max-h-[min(80dvh,calc(var(--vv-height,100dvh)_-_2rem))]')
    expect(classes).toContain('pb-[max(0px,env(safe-area-inset-bottom)_-_var(--vv-inset,0px))]')
    expect(classes).not.toContain('max-h-[80vh]')
  })

  it('sets the keyboard inset on the sheet itself', () => {
    const vv = Object.assign(new EventTarget(), { height: 500, offsetTop: 0, scale: 1 })
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv })
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 800 })
    try {
      const sheet = renderSheet()
      expect(sheet.style.getPropertyValue('--vv-inset')).toBe('300px')
      expect(sheet.style.getPropertyValue('--vv-height')).toBe('500px')
    } finally {
      Reflect.deleteProperty(window, 'visualViewport')
      Reflect.deleteProperty(document.documentElement, 'clientHeight')
    }
  })

  describe('expandable', () => {
    const HALF = 'max-h-[min(var(--sheet-h,50dvh),calc(var(--vv-height,100dvh)_-_2rem))]'
    const FULL = 'max-h-[min(80dvh,calc(var(--vv-height,100dvh)_-_2rem))]'
    const classes = () => screen.getByRole('dialog').className.split(' ')
    // jsdom lays nothing out: content of 900 px in a region of 300 px.
    const overflow = (scrollHeight = 900) => {
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(scrollHeight)
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300)
    }
    // jsdom has no PointerEvent, so fireEvent drops the coordinates.
    const pointer = (type: string, clientY: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY })
      fireEvent(screen.getByText('Inhalt'), event)
    }
    const drag = (from: number, to: number) => {
      pointer('pointerdown', from)
      pointer('pointermove', to)
      pointer('pointerup', to)
    }
    afterEach(() => vi.restoreAllMocks())

    it('opens at half the screen and is pulled up to 80 %', () => {
      overflow()
      renderSheet({ expandable: true })
      expect(classes()).toContain(HALF)
      expect(screen.getByText('Inhalt').parentElement?.className).toContain('overflow-hidden')
      drag(500, 400)
      expect(classes()).toContain(FULL)
      expect(screen.getByText('Inhalt').parentElement?.className).toContain('overflow-y-auto')
    })

    it('springs back after a short pull', () => {
      overflow()
      renderSheet({ expandable: true })
      drag(500, 480)
      expect(classes()).toContain(HALF)
      expect(screen.getByRole('dialog').style.getPropertyValue('--sheet-h')).toBe('')
    })

    it('stays as it is while its content fits', () => {
      overflow(300)
      renderSheet({ expandable: true })
      drag(500, 300)
      expect(classes()).toContain(HALF)
    })

    it('makes room for the keyboard once a field in it has the focus', () => {
      renderSheet({ expandable: true, children: <input aria-label="Suche" /> })
      fireEvent.focus(screen.getByLabelText('Suche'))
      expect(classes()).toContain(FULL)
    })

    it('stays put when a row is ticked: the rows would move under the finger', () => {
      renderSheet({ expandable: true, children: <input type="checkbox" aria-label="Salz" /> })
      fireEvent.focus(screen.getByLabelText('Salz'))
      expect(classes()).toContain(HALF)
    })

    it('opens at half height again after it was pulled up and closed', async () => {
      overflow()
      const ui = (open: boolean) => (
        <BottomSheetRoot open={open}>
          <BottomSheet expandable title="Titel" description="Beschreibung">
            <p>Inhalt</p>
          </BottomSheet>
        </BottomSheetRoot>
      )
      const { rerender } = render(ui(true))
      drag(500, 400)
      expect(classes()).toContain(FULL)
      rerender(ui(false))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await act(() => new Promise((r) => setTimeout(r, 0)))
      rerender(ui(true))
      expect(classes()).toContain(HALF)
    })
  })

  describe('swiping it', () => {
    beforeEach(stubSwiping)
    afterEach(() => {
      vi.useRealTimers()
      vi.restoreAllMocks()
    })

    it('closes from anywhere on the sheet, but not after a short pull', () => {
      const onOpenChange = vi.fn()
      renderSheet({ onOpenChange })
      swipe(screen.getByText('Inhalt'), 40)
      expect(onOpenChange).not.toHaveBeenCalled()
      swipe(screen.getByText('Inhalt'), 300)
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    it('comes back when the caller refuses to close', async () => {
      const sheet = renderSheet({ onOpenChange: () => {} })
      swipe(screen.getByText('Inhalt'), 300)
      await waitFor(() => expect(sheet.style.transform).toBe('translate3d(0, 0, 0)'))
    })

    it('leaves controls with a drag of their own alone', () => {
      const onOpenChange = vi.fn()
      renderSheet({ onOpenChange, children: <div data-vaul-no-drag>Regler</div> })
      swipe(screen.getByText('Regler'), 300)
      expect(onOpenChange).not.toHaveBeenCalled()
    })

    it('swiping a sheet opened from a sheet leaves the lower one alone', () => {
      const [lower, upper] = [vi.fn(), vi.fn()]
      render(
        <BottomSheetRoot open onOpenChange={lower}>
          <BottomSheet title="Unten" description="Erstes Sheet">
            <BottomSheetRoot open onOpenChange={upper}>
              <BottomSheet title="Oben" description="Zweites Sheet">
                <p>Obere Zeile</p>
              </BottomSheet>
            </BottomSheetRoot>
          </BottomSheet>
        </BottomSheetRoot>,
      )
      swipe(screen.getByText('Obere Zeile'), 300)
      expect(upper).toHaveBeenCalledWith(false)
      expect(lower).not.toHaveBeenCalled()
    })

    it('is dragged by its grip only with handleOnly', () => {
      const onOpenChange = vi.fn()
      const sheet = renderSheet({ onOpenChange, handleOnly: true })
      swipe(screen.getByText('Inhalt'), 300)
      expect(onOpenChange).not.toHaveBeenCalled()
      swipe(sheet.querySelector('[data-vaul-handle]')!, 300)
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })
  })

  it.each([
    [true, 1],
    [false, 0],
  ])('modal=%s: a press beside it asks to close %i times', async (modal, times) => {
    const onOpenChange = vi.fn()
    renderSheet({ modal, onOpenChange })
    // Radix listens for presses outside only after a tick.
    await act(() => new Promise((r) => setTimeout(r, 0)))
    fireEvent.pointerDown(document.body)
    expect(onOpenChange).toHaveBeenCalledTimes(times)
  })
})
