import { act, fireEvent, render as rtlRender, screen, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { StrictMode, useState } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Lightbox } from './Lightbox'
import { ref } from '../../test/images'

// The zoom buttons carry tooltips (#614); the app has the provider at its root.
const render = (ui: React.ReactElement) => rtlRender(ui, { wrapper: TooltipProvider })

beforeAll(() => {
  // jsdom has no scrollTo; the thumbnail strip scrolls the current tile into view on mount.
  Element.prototype.scrollTo ??= vi.fn()
})

describe('Lightbox controls', () => {
  it.each(['Schließen', 'Vorheriges Bild', 'Nächstes Bild'])(
    '%s has the 3 px focus ring, white on the dark overlay (#90/#95)',
    (name) => {
      render(<Lightbox images={[ref(1), ref(2)]} index={0} onIndexChange={() => {}} onClose={() => {}} />)
      const classes = screen.getByRole('button', { name }).className.split(/\s+/)
      expect(classes).toEqual(expect.arrayContaining(['focus-visible:ring-[3px]', 'focus-visible:ring-white/60']))
      expect(classes).not.toContain('focus-visible:ring-2')
    },
  )
})

describe('Lightbox image that fails to load', () => {
  it('shows the placeholder, and clicking it keeps the lightbox open', () => {
    const onClose = vi.fn()
    render(<Lightbox images={[ref(1)]} index={0} onIndexChange={() => {}} onClose={onClose} />)

    fireEvent.error(screen.getByAltText('Bild 1'))
    const fallback = screen.getByRole('img', { name: 'Bild 1' })
    expect(fallback.className).toContain('h-[calc(100dvh-140px-env(safe-area-inset-top)-env(safe-area-inset-bottom))]')

    fireEvent.click(fallback)
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('Lightbox thumbnails', () => {
  const images = [ref(1), ref(2), ref(3)]

  it('are named buttons that switch the image', () => {
    const onIndexChange = vi.fn()
    render(<Lightbox images={images} index={0} onIndexChange={onIndexChange} onClose={() => {}} />)

    for (const name of ['Bild 1', 'Bild 2', 'Bild 3']) {
      expect(screen.getByRole('button', { name }).getAttribute('type')).toBe('button')
    }
    expect(screen.getByRole('button', { name: 'Bild 1' }).getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('button', { name: 'Bild 2' }).hasAttribute('aria-current')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Bild 3' }))
    expect(onIndexChange).toHaveBeenCalledWith(2)
  })

  it('Space stays usable on a focused thumbnail, but still cannot reach or scroll the page behind', () => {
    render(
      <>
        <button type="button">Dahinter</button>
        <a href="#x">Link dahinter</a>
        <Lightbox images={images} index={0} onIndexChange={() => {}} onClose={() => {}} />
      </>,
    )
    // fireEvent returns false when a listener called preventDefault (which would cancel the button's click).
    expect(fireEvent.keyDown(screen.getByRole('button', { name: 'Bild 2' }), { key: ' ' })).toBe(true)
    expect(fireEvent.keyDown(screen.getByRole('button', { name: 'Dahinter' }), { key: ' ' })).toBe(false)
    expect(fireEvent.keyDown(screen.getByRole('link', { name: 'Link dahinter' }), { key: ' ' })).toBe(false)
    expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(false)
  })

  it('show a white focus ring with a gap; the active one has a white border, the others are dimmed', () => {
    render(<Lightbox images={images} index={0} onIndexChange={() => {}} onClose={() => {}} />)

    const inactive = screen.getByRole('button', { name: 'Bild 2' }).className.split(/\s+/)
    expect(inactive).toEqual(
      expect.arrayContaining([
        'focus-visible:ring-[3px]',
        'focus-visible:ring-white/60',
        'focus-visible:ring-offset-2',
        'opacity-55',
        // focus lifts the dimming, or the ring would fall below 3:1
        'focus-visible:opacity-100',
        'size-14',
        'phone:size-11',
      ]),
    )
    expect(inactive).not.toContain('border-white')

    const active = screen.getByRole('button', { name: 'Bild 1' }).className.split(/\s+/)
    expect(active).toContain('border-white')
    expect(active).not.toContain('opacity-55')
  })
})

describe('Lightbox keyboard', () => {
  const images = [ref(1), ref(2), ref(3)]
  const press = (key: string) => fireEvent.keyDown(window, { key })

  it('closes on Escape', () => {
    const onClose = vi.fn()
    render(<Lightbox images={images} index={0} onIndexChange={() => {}} onClose={onClose} />)
    press('Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('wraps around with the arrow keys', () => {
    const onIndexChange = vi.fn()
    const { rerender } = render(<Lightbox images={images} index={2} onIndexChange={onIndexChange} onClose={() => {}} />)
    press('ArrowRight')
    expect(onIndexChange).toHaveBeenLastCalledWith(0)

    rerender(<Lightbox images={images} index={0} onIndexChange={onIndexChange} onClose={() => {}} />)
    press('ArrowLeft')
    expect(onIndexChange).toHaveBeenLastCalledWith(2)
  })

  it('steps from the current index after it changes', () => {
    const onIndexChange = vi.fn()
    const { rerender } = render(<Lightbox images={images} index={0} onIndexChange={onIndexChange} onClose={() => {}} />)
    rerender(<Lightbox images={images} index={1} onIndexChange={onIndexChange} onClose={() => {}} />)
    press('ArrowRight')
    expect(onIndexChange).toHaveBeenCalledExactlyOnceWith(2)
  })

  it('calls the current handlers when only they change', () => {
    const oldIndexChange = vi.fn()
    const oldClose = vi.fn()
    const { rerender } = render(
      <Lightbox images={images} index={0} onIndexChange={oldIndexChange} onClose={oldClose} />,
    )
    const newIndexChange = vi.fn()
    const newClose = vi.fn()
    rerender(<Lightbox images={images} index={0} onIndexChange={newIndexChange} onClose={newClose} />)

    press('ArrowRight')
    press('Escape')
    expect(newIndexChange).toHaveBeenCalledExactlyOnceWith(1)
    expect(newClose).toHaveBeenCalledTimes(1)
    expect(oldIndexChange).not.toHaveBeenCalled()
    expect(oldClose).not.toHaveBeenCalled()
  })

  it('ignores keys after unmount', () => {
    const onIndexChange = vi.fn()
    const onClose = vi.fn()
    const { unmount } = render(<Lightbox images={images} index={0} onIndexChange={onIndexChange} onClose={onClose} />)
    unmount()
    press('ArrowRight')
    press('Escape')
    expect(onIndexChange).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('Lightbox focus (#300)', () => {
  const images = [ref(1), ref(2), ref(3)]
  const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey })

  // A page with an opener button; the lightbox closes through its own onClose.
  function Page({ keepOpener = true }: { keepOpener?: boolean }) {
    const [open, setOpen] = useState(false)
    return (
      <>
        {(keepOpener || !open) && (
          <button type="button" onClick={() => setOpen(true)}>
            Öffnen
          </button>
        )}
        {open && <Lightbox images={images} index={0} onIndexChange={() => {}} onClose={() => setOpen(false)} />}
      </>
    )
  }
  const open = () => {
    const opener = screen.getByRole('button', { name: 'Öffnen' })
    // jsdom doesn't focus on click; a keyboard user has the opener focused.
    opener.focus()
    fireEvent.click(opener)
    return opener
  }

  it('is a named modal dialog', () => {
    render(<Lightbox images={images} index={0} onIndexChange={() => {}} onClose={() => {}} />)
    expect(screen.getByRole('dialog', { name: 'Fotos' }).getAttribute('aria-modal')).toBe('true')
  })

  it('moves focus to the close button on open', () => {
    render(<Page />)
    open()
    const close = screen.getByRole('button', { name: 'Schließen' })
    expect(document.activeElement).toBe(close)
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
  })

  it('Tab on the last control wraps to the first, Shift+Tab on the first to the last', () => {
    render(<Lightbox images={images} index={0} onIndexChange={() => {}} onClose={() => {}} />)
    const close = screen.getByRole('button', { name: 'Schließen' })
    const lastThumb = screen.getByRole('button', { name: 'Bild 3' })

    lastThumb.focus()
    expect(tab()).toBe(false)
    expect(document.activeElement).toBe(close)

    expect(tab(true)).toBe(false)
    expect(document.activeElement).toBe(lastThumb)
  })

  it('leaves Tab between inner controls to the browser', () => {
    render(<Lightbox images={images} index={0} onIndexChange={() => {}} onClose={() => {}} />)
    screen.getByRole('button', { name: 'Bild 2' }).focus()
    expect(tab()).toBe(true)
    expect(tab(true)).toBe(true)
  })

  it('pulls focus back in from the page behind or from the dialog container', () => {
    render(
      <>
        <button type="button">Dahinter</button>
        <Lightbox images={images} index={0} onIndexChange={() => {}} onClose={() => {}} />
      </>,
    )
    const close = screen.getByRole('button', { name: 'Schließen' })
    const lastThumb = screen.getByRole('button', { name: 'Bild 3' })

    screen.getByRole('button', { name: 'Dahinter' }).focus()
    expect(tab()).toBe(false)
    expect(document.activeElement).toBe(close)

    // A click on the image or the counter focuses the container itself.
    screen.getByRole('dialog').focus()
    expect(tab(true)).toBe(false)
    expect(document.activeElement).toBe(lastThumb)

    lastThumb.blur()
    expect(document.activeElement).toBe(document.body)
    expect(fireEvent.keyDown(document.body, { key: 'Tab' })).toBe(false)
    expect(document.activeElement).toBe(close)
  })

  it('with a single image, Tab stays between the close button and the zoom (#614)', () => {
    render(<Lightbox images={[ref(1)]} index={0} onIndexChange={() => {}} onClose={() => {}} />)
    const close = screen.getByRole('button', { name: 'Schließen' })
    // „Verkleinern“ is disabled at 1×, so „Vergrößern“ is the last control.
    expect(tab(true)).toBe(false)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Vergrößern' }))
    expect(tab()).toBe(false)
    expect(document.activeElement).toBe(close)
  })

  it('ignores Tab with Ctrl, Alt or Meta', () => {
    render(<Lightbox images={images} index={0} onIndexChange={() => {}} onClose={() => {}} />)
    screen.getByRole('button', { name: 'Bild 3' }).focus()
    for (const mod of ['ctrlKey', 'altKey', 'metaKey']) {
      expect(fireEvent.keyDown(document.activeElement!, { key: 'Tab', [mod]: true })).toBe(true)
    }
  })

  it.each([
    ['Escape', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })],
    ['the close button', () => fireEvent.click(screen.getByRole('button', { name: 'Schließen' }))],
    ['a click on the empty stage', () => fireEvent.click(screen.getByAltText('Bild 1').parentElement!)],
  ])('returns focus to the opener after closing via %s', (_, close) => {
    render(<Page />)
    const opener = open()
    expect(document.activeElement).not.toBe(opener)
    close()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('returns focus to the opener under StrictMode too (effects run twice)', () => {
    render(
      <StrictMode>
        <Page />
      </StrictMode>,
    )
    const opener = open()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Schließen' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(document.activeElement).toBe(opener)
  })

  it('does not try to restore focus to an opener that is gone', () => {
    render(<Page keepOpener={false} />)
    open()
    expect(screen.queryByRole('button', { name: 'Öffnen' })).toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })
})

describe('Lightbox layout', () => {
  const six = [1, 2, 3, 4, 5, 6].map(ref)

  it('shows the counter "2 / 6" and the close button in the top bar, no caption', () => {
    render(<Lightbox images={six} index={1} onIndexChange={() => {}} onClose={() => {}} />)
    const dialog = screen.getByRole('dialog', { name: 'Fotos' })
    const counter = screen.getByText('2 / 6')
    expect(counter.getAttribute('aria-live')).toBe('polite')
    // one text node, so the live region reads "3 / 6" on a change, not just "3"
    expect(counter.childNodes).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Schließen' })).toBeTruthy()
    // the image name is only the alt text / thumbnail label now, not a visible caption
    expect(within(dialog).queryByText('Bild 2')).toBeNull()
  })

  it('hides the arrow buttons on the phone', () => {
    render(<Lightbox images={six} index={0} onIndexChange={() => {}} onClose={() => {}} />)
    for (const name of ['Vorheriges Bild', 'Nächstes Bild']) {
      expect(screen.getByRole('button', { name }).className.split(/\s+/)).toContain('phone:hidden')
    }
  })

  it('with a single image: "1 / 1", no arrows, no thumbnails', () => {
    render(<Lightbox images={[ref(1)]} index={0} onIndexChange={() => {}} onClose={() => {}} />)
    expect(screen.getByText('1 / 1')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Nächstes Bild' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Bild 1' })).toBeNull()
  })

  it('closes on a click on the empty stage or the top bar, not on the image or the counter', () => {
    const onClose = vi.fn()
    render(<Lightbox images={six} index={0} onIndexChange={() => {}} onClose={onClose} />)
    fireEvent.click(screen.getByAltText('Bild 1'))
    fireEvent.click(screen.getByText('1 / 6'))
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByAltText('Bild 1').parentElement!)
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('1 / 6').parentElement!)
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('Lightbox swipe', () => {
  const images = [ref(1), ref(2), ref(3)]
  const stageOf = () => screen.getByAltText(/^Bild \d$/).closest<HTMLElement>('.touch-none')!
  const swipe = (dx: number, dy = 0, pointerType = 'touch') => {
    const stage = stageOf()
    fireEvent.pointerDown(stage, { pointerId: 1, pointerType, isPrimary: true, clientX: 200, clientY: 300 })
    fireEvent.pointerUp(stage, { pointerId: 1, pointerType, isPrimary: true, clientX: 200 + dx, clientY: 300 + dy })
  }
  const setup = (index = 0) => {
    const onIndexChange = vi.fn()
    const onClose = vi.fn()
    render(<Lightbox images={images} index={index} onIndexChange={onIndexChange} onClose={onClose} />)
    return { onIndexChange, onClose }
  }

  it('a swipe to the left shows the next image, to the right the previous one, wrapping around', () => {
    const { onIndexChange } = setup(0)
    swipe(-80)
    expect(onIndexChange).toHaveBeenLastCalledWith(1)
    swipe(80)
    expect(onIndexChange).toHaveBeenLastCalledWith(2)
  })

  it('works with a pen too', () => {
    const { onIndexChange } = setup(0)
    swipe(-80, 0, 'pen')
    expect(onIndexChange).toHaveBeenCalledExactlyOnceWith(1)
  })

  it.each([
    ['too short', 20, 0, 'touch'],
    ['mostly vertical', 60, 90, 'touch'],
    ['a mouse drag', -80, 0, 'mouse'],
  ])('ignores %s', (_name, dx, dy, pointerType) => {
    const { onIndexChange } = setup(0)
    swipe(dx, dy, pointerType)
    expect(onIndexChange).not.toHaveBeenCalled()
  })

  it('ignores a cancelled gesture', () => {
    const { onIndexChange } = setup(0)
    const stage = stageOf()
    fireEvent.pointerDown(stage, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 200, clientY: 0 })
    fireEvent.pointerCancel(stage, { pointerId: 1, pointerType: 'touch' })
    fireEvent.pointerUp(stage, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 100, clientY: 0 })
    expect(onIndexChange).not.toHaveBeenCalled()
  })

  it('the click that ends a swipe does not close; the next tap on the stage does', () => {
    const { onClose } = setup(0)
    swipe(-80)
    fireEvent.click(stageOf(), { detail: 1 })
    expect(onClose).not.toHaveBeenCalled()

    // a swipe without a trailing click must not swallow the next tap
    swipe(-80)
    swipe(0)
    fireEvent.click(stageOf(), { detail: 1 })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('keeps the thumbnail strip finger-scrollable while the page behind stays locked', () => {
    setup(0)
    const strip = screen.getByRole('button', { name: 'Bild 2' }).parentElement!
    expect(fireEvent.touchMove(strip, { touches: [{ identifier: 0, target: strip }] })).toBe(true)
    expect(fireEvent.touchMove(stageOf(), { touches: [{ identifier: 0, target: stageOf() }] })).toBe(false)
    // only horizontal panning, and it never chains to the page
    expect(strip.className.split(/\s+/)).toEqual(expect.arrayContaining(['touch-pan-x', 'overscroll-contain']))
  })

  it('a pinch (second finger down) never ends as a swipe', () => {
    const { onIndexChange } = setup(0)
    const stage = stageOf()
    fireEvent.pointerDown(stage, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 200, clientY: 0 })
    fireEvent.pointerDown(stage, { pointerId: 2, pointerType: 'touch', isPrimary: false, clientX: 300, clientY: 0 })
    fireEvent.pointerUp(stage, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 100, clientY: 0 })
    expect(onIndexChange).not.toHaveBeenCalled()
  })

  it('the stage keeps the browser from taking over the drag (no pointercancel)', () => {
    setup(0)
    expect(stageOf().className.split(/\s+/)).toContain('touch-none')
  })

  it('a keyboard click on an arrow after a swipe without trailing click still steps', () => {
    const { onIndexChange } = setup(0)
    swipe(-80)
    fireEvent.click(screen.getByRole('button', { name: 'Nächstes Bild' }), { detail: 0 })
    expect(onIndexChange).toHaveBeenCalledTimes(2)
  })

  it('a pinch that starts on the thumbnail strip does not reach the page', () => {
    setup(0)
    const strip = screen.getByRole('button', { name: 'Bild 2' }).parentElement!
    const twoFingers = [
      { identifier: 0, target: strip },
      { identifier: 1, target: strip },
    ]
    expect(fireEvent.touchMove(strip, { touches: twoFingers })).toBe(false)
  })

  it('a lost pointerup does not block later swipes', () => {
    const { onIndexChange } = setup(0)
    fireEvent.pointerDown(stageOf(), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 200, clientY: 0 })
    swipe(-80)
    expect(onIndexChange).toHaveBeenCalledExactlyOnceWith(1)
  })
})

describe('Lightbox slide and drag (#613)', () => {
  const images = [ref(1), ref(2), ref(3), ref(4)]
  const track = () => screen.getByTestId('lightbox-track')
  const panelImages = () =>
    [...track().children].map(
      (p) =>
        p
          .querySelector('img')
          ?.getAttribute('src')
          ?.match(/(\d+)\D*$/)?.[1],
    )
  const stage = () => track().closest<HTMLElement>('.touch-none')!
  let clock = 0
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  function setup(start = 0, list = images, strict = false) {
    clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const onIndexChange = vi.fn()
    function Harness() {
      const [index, setIndex] = useState(start)
      return (
        <Lightbox
          images={list}
          index={index}
          onIndexChange={(i) => {
            onIndexChange(i)
            setIndex(i)
          }}
          onClose={() => {}}
        />
      )
    }
    render(
      strict ? (
        <StrictMode>
          <Harness />
        </StrictMode>
      ) : (
        <Harness />
      ),
    )
    return { onIndexChange }
  }
  const down = (x = 500, y = 300) =>
    fireEvent.pointerDown(stage(), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y })
  const move = (x: number, y = 300, at = clock) => {
    clock = at
    fireEvent.pointerMove(stage(), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y })
  }
  const up = (x: number, y = 300, at = clock) => {
    clock = at
    fireEvent.pointerUp(stage(), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y })
  }
  const settle = () =>
    act(() => {
      fireEvent.transitionEnd(track())
    })

  it('rests with the shown image alone and no transform', () => {
    setup(1)
    expect(track().children).toHaveLength(1)
    expect(track().style.transform).toBe('')
  })

  it('the image follows the finger, its neighbours already beside it', () => {
    setup(0)
    down()
    move(450, 300, 100)
    // Wrapping: left of the first image is the last one.
    expect(panelImages()).toHaveLength(3)
    expect(track().style.transform).toBe('translateX(calc(-100% + -50px))')
    expect(track().className).not.toContain('transition-transform')
  })

  it('pages on a slow drag over 20 % of the width and slides on from where the finger let go', () => {
    const { onIndexChange } = setup(0)
    // jsdom has no layout: the stage counts as the window's 1024 px, so 20 % is 205 px.
    down(800)
    move(700, 300, 400)
    move(560, 300, 900)
    up(560, 300, 1000)
    expect(onIndexChange).toHaveBeenCalledExactlyOnceWith(1)
    expect(track().children).toHaveLength(2)
    expect(track().className).toContain('transition-transform')
    expect(track().style.transform).toBe('translateX(-100%)')
    settle()
    expect(track().children).toHaveLength(1)
    expect(track().style.transform).toBe('')
  })

  it('springs back after a short slow drag, without paging', () => {
    const { onIndexChange } = setup(0)
    down(800)
    move(700, 300, 500)
    up(700, 300, 1000)
    expect(onIndexChange).not.toHaveBeenCalled()
    expect(track().className).toContain('transition-transform')
    expect(track().style.transform).toBe('translateX(calc(-100% + 0px))')
    settle()
    expect(track().children).toHaveLength(1)
  })

  it('pages on a short fast swipe', () => {
    const { onIndexChange } = setup(1)
    down(500)
    move(530, 300, 20)
    up(560, 300, 50)
    expect(onIndexChange).toHaveBeenCalledExactlyOnceWith(0)
  })

  it('a vertical gesture neither drags nor pages', () => {
    const { onIndexChange } = setup(0)
    down(500, 300)
    move(505, 360, 100)
    up(400, 400, 200)
    expect(onIndexChange).not.toHaveBeenCalled()
    expect(track().children).toHaveLength(1)
  })

  it('with one image the drag gives way a little and never pages (rubber band)', () => {
    const { onIndexChange } = setup(0, [ref(1)])
    down(500)
    move(600, 300, 500)
    expect(track().style.transform).toBe('translateX(calc(0% + 30px))')
    up(800, 300, 600)
    expect(onIndexChange).not.toHaveBeenCalled()
  })

  it('arrows, keys and thumbnails slide; wrapping from the last image runs like „weiter“', () => {
    setup(3)
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    // [old 4, new 1], sliding left.
    expect(panelImages()).toEqual(['4', '1'])
    expect(track().style.transform).toBe('translateX(-100%)')
    settle()

    fireEvent.click(screen.getByRole('button', { name: 'Nächstes Bild' }))
    expect(panelImages()).toEqual(['1', '2'])
    settle()

    // A thumbnail further back slides the other way: [new 1, old 2], to 0.
    fireEvent.click(screen.getByRole('button', { name: 'Bild 1' }))
    expect(panelImages()).toEqual(['1', '2'])
    expect(track().style.transform).toBe('translateX(0%)')
    // Only the shown image has a name; the old one is hidden from screen readers.
    expect(
      within(track())
        .getAllByRole('img')
        .map((i) => i.getAttribute('alt')),
    ).toEqual(['Bild 1'])
  })

  it('keeps the direction under StrictMode (renders twice): wrapping still slides like „weiter“', () => {
    setup(3, images, true)
    fireEvent.click(screen.getByRole('button', { name: 'Nächstes Bild' }))
    expect(panelImages()).toEqual(['4', '1'])
    expect(track().style.transform).toBe('translateX(-100%)')
  })

  it('keeps the image already on screen when a drag pages (no rebuilt <img>)', () => {
    setup(0)
    down(800)
    move(500, 300, 900)
    const next = track().children[2].querySelector('img')
    up(500, 300, 1000)
    expect(track().children[1].querySelector('img')).toBe(next)
  })

  it('ends a slide even without transitionend', () => {
    vi.useFakeTimers()
    setup(0)
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(track().children).toHaveLength(2)
    act(() => {
      vi.advanceTimersByTime(400)
    })
    expect(track().children).toHaveLength(1)
  })

  describe('with reduced motion', () => {
    const reduce = () => {
      const real = window.matchMedia
      vi.spyOn(window, 'matchMedia').mockImplementation((q) =>
        q === '(prefers-reduced-motion: reduce)'
          ? ({ matches: true, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList)
          : real(q),
      )
    }

    it('cross-fades instead of sliding', () => {
      reduce()
      setup(0)
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      expect(track().children).toHaveLength(1)
      expect(track().style.transform).toBe('')
      expect(track().className).not.toContain('transition-transform')
      expect(screen.getByAltText('Bild 2').className).toContain('animate-lightbox-fade')
    })

    it('still drags, and snaps back without motion', () => {
      reduce()
      setup(0)
      down(800)
      move(700, 300, 500)
      expect(track().style.transform).toBe('translateX(calc(-100% + -100px))')
      up(700, 300, 1000)
      expect(track().style.transform).toBe('')
      expect(track().className).not.toContain('transition-transform')
    })
  })
})

describe('Lightbox zoom (#614)', () => {
  const images = [ref(1), ref(2), ref(3)]
  // jsdom has no layout: a 400 × 600 stage with an image of the same size.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(400)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
  })
  afterEach(() => vi.restoreAllMocks())

  function setup(start = 0) {
    const onIndexChange = vi.fn()
    const onClose = vi.fn()
    function Harness() {
      const [index, setIndex] = useState(start)
      return (
        <Lightbox
          images={images}
          index={index}
          onIndexChange={(i) => {
            onIndexChange(i)
            setIndex(i)
          }}
          onClose={onClose}
        />
      )
    }
    render(<Harness />)
    return { onIndexChange, onClose }
  }
  const zoomBox = () => screen.getByTestId('lightbox-track').querySelector<HTMLElement>('[data-current] > div')!
  const scale = () => Number(/scale\(([\d.]+)\)/.exec(zoomBox().style.transform)?.[1] ?? 1)
  const stage = () => screen.getByTestId('lightbox-track').closest<HTMLElement>('.touch-none')!
  const key = (k: string) => fireEvent.keyDown(window, { key: k })
  const announced = () => document.querySelector('[aria-live="polite"].sr-only')?.textContent

  it('a double click toggles between 1× and 2.5×, easing', () => {
    setup()
    fireEvent.pointerDown(stage(), { pointerId: 1, pointerType: 'mouse', isPrimary: true })
    fireEvent.doubleClick(screen.getByAltText('Bild 1'))
    expect(scale()).toBe(2.5)
    expect(zoomBox().className).toContain('transition-transform')
    expect(announced()).toBe('250 %')
    fireEvent.doubleClick(screen.getByAltText('Bild 1'))
    expect(scale()).toBe(1)
    expect(announced()).toBe('100 %')
  })

  it('+ and − step, 0 resets; the buttons are disabled at the limits', () => {
    setup()
    const zoomIn = screen.getByRole('button', { name: 'Vergrößern' })
    const zoomOut = screen.getByRole('button', { name: 'Verkleinern' })
    expect(zoomOut.hasAttribute('disabled')).toBe(true)
    key('+')
    expect(scale()).toBe(1.5)
    key('+')
    key('+')
    expect(scale()).toBe(2.5)
    key('-')
    expect(scale()).toBe(2)
    key('0')
    expect(scale()).toBe(1)
    for (let i = 0; i < 6; i++) fireEvent.click(zoomIn)
    expect(scale()).toBe(4)
    expect(zoomIn.hasAttribute('disabled')).toBe(true)
    expect(zoomOut.hasAttribute('disabled')).toBe(false)
  })

  it('a new image starts at 1×', () => {
    setup()
    key('+')
    expect(scale()).toBe(1.5)
    key('ArrowRight')
    expect(scale()).toBe(1)
  })

  it('zoomed, a horizontal drag moves the image instead of paging; at the edge it pages again', () => {
    const { onIndexChange } = setup()
    key('+')
    key('+')
    // 2×: 800 px wide on a 400 px stage, so it may move ±200 px.
    const drag = (from: number, to: number) => {
      fireEvent.pointerDown(stage(), {
        pointerId: 1,
        pointerType: 'touch',
        isPrimary: true,
        clientX: from,
        clientY: 300,
      })
      fireEvent.pointerMove(stage(), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: to, clientY: 300 })
      fireEvent.pointerUp(stage(), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: to, clientY: 300 })
    }
    drag(300, 0)
    expect(onIndexChange).not.toHaveBeenCalled()
    expect(zoomBox().style.transform).toBe('translate(-200px, 0px) scale(2)')
    // Now at the right edge: pulling further left pages.
    drag(300, 0)
    expect(onIndexChange).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('zoomed, the mouse pans, and the click after it does not close', () => {
    const { onClose } = setup()
    key('+')
    key('+')
    fireEvent.pointerDown(stage(), { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 200, clientY: 300 })
    fireEvent.pointerMove(stage(), { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 260, clientY: 300 })
    fireEvent.pointerUp(stage(), { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 260, clientY: 300 })
    fireEvent.click(stage(), { detail: 1 })
    expect(zoomBox().style.transform).toBe('translate(60px, 0px) scale(2)')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('the wheel zooms about the pointer', () => {
    setup()
    fireEvent.wheel(stage(), { deltaY: -400, clientX: 0, clientY: 0 })
    expect(scale()).toBeCloseTo(Math.exp(0.8))
    expect(zoomBox().className).not.toContain('transition-transform')
  })

  it('a pinch zooms with the fingers', () => {
    setup()
    const p = (id: number, x: number, primary = id === 1) => ({
      pointerId: id,
      pointerType: 'touch',
      isPrimary: primary,
      clientX: x,
      clientY: 300,
    })
    fireEvent.pointerDown(stage(), p(1, 150))
    fireEvent.pointerDown(stage(), p(2, 250))
    fireEvent.pointerMove(stage(), p(2, 350))
    expect(scale()).toBe(2)
    fireEvent.pointerUp(stage(), p(2, 350))
    fireEvent.pointerUp(stage(), p(1, 150))
    expect(scale()).toBe(2)
  })

  it('a double tap toggles the zoom', () => {
    setup()
    const tap = () => {
      fireEvent.pointerDown(stage(), {
        pointerId: 1,
        pointerType: 'touch',
        isPrimary: true,
        clientX: 200,
        clientY: 300,
      })
      fireEvent.pointerUp(stage(), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 200, clientY: 300 })
    }
    tap()
    expect(scale()).toBe(1)
    tap()
    expect(scale()).toBe(2.5)
  })

  it("a double click or double tap on a button is the button's, not a zoom toggle", () => {
    setup()
    const zoomIn = screen.getByRole('button', { name: 'Vergrößern' })
    fireEvent.pointerDown(zoomIn, { pointerId: 1, pointerType: 'mouse', isPrimary: true })
    fireEvent.click(zoomIn)
    fireEvent.click(zoomIn)
    fireEvent.doubleClick(zoomIn)
    expect(scale()).toBe(2)
    const next = screen.getByRole('button', { name: 'Nächstes Bild' })
    for (let i = 0; i < 2; i++) {
      fireEvent.pointerDown(next, { pointerId: 2, pointerType: 'touch', isPrimary: true, clientX: 380, clientY: 300 })
      fireEvent.pointerUp(next, { pointerId: 2, pointerType: 'touch', isPrimary: true, clientX: 380, clientY: 300 })
    }
    expect(scale()).toBe(2)
  })

  it('announces a pinch once it ends, not while the fingers move', () => {
    setup()
    const p = (id: number, x: number) => ({
      pointerId: id,
      pointerType: 'touch',
      isPrimary: id === 1,
      clientX: x,
      clientY: 300,
    })
    fireEvent.pointerDown(stage(), p(1, 150))
    fireEvent.pointerDown(stage(), p(2, 250))
    fireEvent.pointerMove(stage(), p(2, 300))
    fireEvent.pointerMove(stage(), p(2, 350))
    expect(announced()).toBe('')
    fireEvent.pointerUp(stage(), p(2, 350))
    expect(announced()).toBe('200 %')
  })

  it('leaves Ctrl/Cmd with +, − and 0 to the browser', () => {
    setup()
    fireEvent.keyDown(window, { key: '+', ctrlKey: true })
    fireEvent.keyDown(window, { key: '+', metaKey: true })
    expect(scale()).toBe(1)
  })

  it('Esc first resets the zoom, then closes', () => {
    const { onClose } = setup()
    key('+')
    key('Escape')
    expect(scale()).toBe(1)
    expect(onClose).not.toHaveBeenCalled()
    key('Escape')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('with reduced motion, jumps without easing', () => {
    const real = window.matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation((q) =>
      q === '(prefers-reduced-motion: reduce)'
        ? ({ matches: true, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList)
        : real(q),
    )
    setup()
    key('+')
    expect(scale()).toBe(1.5)
    expect(zoomBox().className).not.toContain('transition-transform')
  })
})
