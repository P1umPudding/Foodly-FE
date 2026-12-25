import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Rating } from './Rating'
import { foodly } from '../../api'
import type { Recipe } from '../../api/protocol'
import { setViewport } from '../../test/viewport'
import { drag, stubSliderPointer } from '../../test/slider'

const currentUser = vi.hoisted(() => ({ id: 1 as number | null }))
vi.mock('../../api', () => ({ foodly: { setMyRating: vi.fn(), clearMyRating: vi.fn() } }))
vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => currentUser.id,
  useUser: (id: number) => ({ id, name: `User ${id}`, profilePicture: null }),
}))

function recipe(overrides: Partial<Recipe> = {}): Recipe {
  return {
    id: 5,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'Base',
    tags: [],
    source: null,
    rating: [],
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: null,
    sizeText: null,
    notes: [],
    mainImage: null,
    images: [],
    sections: [],
    ...overrides,
  }
}

beforeEach(stubSliderPointer)
afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  currentUser.id = 1
})

// stubSliderPointer makes the track 180 px wide: 1–5 stars map to 0–180, so 45 px per star.
const x = (stars: number) => (stars - 1) * 45
const thumb = () => screen.getByRole('slider')
const sliderRoot = () => document.querySelector<HTMLElement>('[data-slot=slider]')!

function Stateful({ initial, onChange }: { initial: Recipe; onChange?: (r: Recipe) => void }) {
  const [current, setCurrent] = useState(initial)
  return (
    <Rating
      recipe={current}
      onChange={(r) => {
        onChange?.(r)
        setCurrent(r)
      }}
    />
  )
}

function open(r: Recipe, onChange = vi.fn()) {
  render(<Rating recipe={r} onChange={onChange} />)
  fireEvent.click(screen.getByRole('button', { name: /von 5|Bewerten/ }))
  return onChange
}

describe('Rating', () => {
  it('offers a first rating on an unrated recipe', () => {
    render(<Rating recipe={recipe()} />)
    expect(screen.getByText('Bewerten')).toBeTruthy()
  })

  it('shows the value while dragging and saves once, on release', async () => {
    const updated = recipe({ rating: [{ user: 1, rating: 4.25 }] })
    vi.mocked(foodly.setMyRating).mockResolvedValue(updated)
    const onChange = open(recipe({ rating: [{ user: 1, rating: 2 }] }))
    await screen.findByText('Deine Bewertung')

    fireEvent.pointerDown(sliderRoot(), { pointerId: 1, clientX: x(3), button: 0 })
    fireEvent.pointerMove(sliderRoot(), { pointerId: 1, clientX: x(4.25) })
    expect(screen.getByText('4,25')).toBeTruthy()
    expect(thumb().getAttribute('aria-valuetext')).toBe('4,25 von 5 Sternen')
    expect(foodly.setMyRating).not.toHaveBeenCalled()

    fireEvent.pointerUp(sliderRoot(), { pointerId: 1, clientX: x(4.25) })
    await waitFor(() => expect(foodly.setMyRating).toHaveBeenCalledTimes(1))
    expect(foodly.setMyRating).toHaveBeenCalledWith(5, 4.25)
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(updated))
    // Ratings are stored on the server now (#476): no demo hint.
    expect(screen.queryByText(/^Demo:/)).toBeNull()
  })

  it('snaps a drag to quarter stars', async () => {
    vi.mocked(foodly.setMyRating).mockResolvedValue(recipe())
    open(recipe({ rating: [{ user: 1, rating: 2 }] }))
    await screen.findByText('Deine Bewertung')
    drag(sliderRoot(), x(3), x(3.6))
    await waitFor(() => expect(foodly.setMyRating).toHaveBeenCalledWith(5, 3.5))
  })

  it('steps by a quarter with the arrow keys, Home and End jump to 1 and 5', async () => {
    vi.mocked(foodly.setMyRating).mockImplementation(async (_id, rating) => recipe({ rating: [{ user: 1, rating }] }))
    render(<Stateful initial={recipe({ rating: [{ user: 1, rating: 4 }] })} />)
    fireEvent.click(screen.getByRole('button', { name: /von 5/ }))
    await screen.findByText('Deine Bewertung')

    fireEvent.keyDown(thumb(), { key: 'ArrowRight' })
    await waitFor(() => expect(foodly.setMyRating).toHaveBeenLastCalledWith(5, 4.25))
    fireEvent.keyDown(thumb(), { key: 'ArrowLeft' })
    await waitFor(() => expect(foodly.setMyRating).toHaveBeenLastCalledWith(5, 4))
    fireEvent.keyDown(thumb(), { key: 'Home' })
    await waitFor(() => expect(foodly.setMyRating).toHaveBeenLastCalledWith(5, 1))
    fireEvent.keyDown(thumb(), { key: 'End' })
    await waitFor(() => expect(foodly.setMyRating).toHaveBeenLastCalledWith(5, 5))
    expect(foodly.setMyRating).toHaveBeenCalledTimes(4)
    await waitFor(() => expect(thumb().getAttribute('aria-valuetext')).toBe('5,0 von 5 Sternen'))
  })

  it('saves fast steps in order, one after another', async () => {
    const resolvers: (() => void)[] = []
    vi.mocked(foodly.setMyRating).mockImplementation(
      (_id, rating) =>
        new Promise((resolve) => resolvers.push(() => resolve(recipe({ rating: [{ user: 1, rating }] })))),
    )
    const onChange = vi.fn()
    render(<Stateful initial={recipe({ rating: [{ user: 1, rating: 4 }] })} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /von 5/ }))
    await screen.findByText('Deine Bewertung')

    fireEvent.keyDown(thumb(), { key: 'ArrowRight' })
    fireEvent.keyDown(thumb(), { key: 'ArrowRight' })
    // The slider stays usable (a disabled thumb would lose focus) and shows the newest value.
    expect(thumb().hasAttribute('data-disabled')).toBe(false)
    expect(thumb().getAttribute('aria-valuenow')).toBe('4.5')
    await waitFor(() => expect(resolvers).toHaveLength(1))
    resolvers[0]()
    await waitFor(() => expect(resolvers).toHaveLength(2))
    expect(thumb().getAttribute('aria-valuenow')).toBe('4.5')
    resolvers[1]()
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2))
    expect(vi.mocked(foodly.setMyRating).mock.calls.map(([, r]) => r)).toEqual([4.25, 4.5])
    expect(thumb().getAttribute('aria-valuenow')).toBe('4.5')
  })

  it('keeps the newest value while an older save of the same value lands (4 → 4,25 → 4 → 4,25)', async () => {
    const resolvers: (() => void)[] = []
    vi.mocked(foodly.setMyRating).mockImplementation(
      (_id, rating) =>
        new Promise((resolve) => resolvers.push(() => resolve(recipe({ rating: [{ user: 1, rating }] })))),
    )
    render(<Stateful initial={recipe({ rating: [{ user: 1, rating: 4 }] })} />)
    fireEvent.click(screen.getByRole('button', { name: /von 5/ }))
    await screen.findByText('Deine Bewertung')

    fireEvent.keyDown(thumb(), { key: 'ArrowRight' })
    fireEvent.keyDown(thumb(), { key: 'ArrowLeft' })
    fireEvent.keyDown(thumb(), { key: 'ArrowRight' })
    await waitFor(() => expect(resolvers).toHaveLength(1))
    resolvers[0]()
    await waitFor(() => expect(resolvers).toHaveLength(2))
    resolvers[1]()
    await waitFor(() => expect(resolvers).toHaveLength(3))
    // Save 2 handed back 4, but the newest input is still 4,25.
    expect(thumb().getAttribute('aria-valuenow')).toBe('4.25')
    resolvers[2]()
    await waitFor(() => expect(vi.mocked(foodly.setMyRating)).toHaveBeenCalledTimes(3))
    expect(thumb().getAttribute('aria-valuenow')).toBe('4.25')
  })

  it('follows the recipe again after a drag back to the start', async () => {
    const { rerender } = render(<Rating recipe={recipe({ rating: [{ user: 1, rating: 3 }] })} />)
    fireEvent.click(screen.getByRole('button', { name: /von 5/ }))
    await screen.findByText('Deine Bewertung')
    drag(sliderRoot(), x(3), x(4), x(3))
    expect(foodly.setMyRating).not.toHaveBeenCalled()
    rerender(<Rating recipe={recipe({ rating: [{ user: 1, rating: 2.5 }] })} />)
    expect(thumb().getAttribute('aria-valuenow')).toBe('2.5')
  })

  it('vibrates on each step', async () => {
    const vibrate = vi.fn(() => true)
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    vi.mocked(foodly.setMyRating).mockResolvedValue(recipe())
    open(recipe({ rating: [{ user: 1, rating: 3 }] }))
    await screen.findByText('Deine Bewertung')
    fireEvent.pointerDown(sliderRoot(), { pointerId: 1, clientX: x(3.25), button: 0 })
    fireEvent.pointerMove(sliderRoot(), { pointerId: 1, clientX: x(3.5) })
    fireEvent.pointerMove(sliderRoot(), { pointerId: 1, clientX: x(3.5) })
    expect(vibrate).toHaveBeenCalledTimes(2)
    expect(vibrate).toHaveBeenCalledWith(5)
    delete (navigator as { vibrate?: unknown }).vibrate
  })

  it('rings the slider box on keyboard focus, rated or not', async () => {
    open(recipe({ rating: [{ user: 1, rating: 3 }] }))
    await screen.findByText('Deine Bewertung')
    expect(sliderRoot().parentElement!.className.split(/\s+/)).toContain('has-[[role=slider]:focus-visible]:ring-[3px]')
  })

  it('starts empty while unrated, and the first tap sets the value', async () => {
    vi.mocked(foodly.setMyRating).mockResolvedValue(recipe({ rating: [{ user: 1, rating: 1 }] }))
    open(recipe())
    const panel = await screen.findByRole('dialog')
    expect(within(panel).getByText('Bewerten')).toBeTruthy()
    expect(thumb().getAttribute('aria-valuetext')).toBe('Nicht bewertet')
    // Even a tap at the far left, on 1, is a change from „no rating“.
    drag(sliderRoot(), x(1))
    await waitFor(() => expect(foodly.setMyRating).toHaveBeenCalledWith(5, 1))
  })

  it('sets a first rating from the keyboard', async () => {
    vi.mocked(foodly.setMyRating).mockResolvedValue(recipe({ rating: [{ user: 1, rating: 1 }] }))
    open(recipe())
    await screen.findByText('Deine Bewertung')
    fireEvent.keyDown(thumb(), { key: 'Home' })
    await waitFor(() => expect(foodly.setMyRating).toHaveBeenCalledWith(5, 1))
  })

  it('names the thumb after the label', async () => {
    open(recipe({ rating: [{ user: 1, rating: 3 }] }))
    expect(await screen.findByRole('slider', { name: 'Deine Bewertung' })).toBeTruthy()
  })

  it('removes the own rating', async () => {
    const cleared = recipe()
    vi.mocked(foodly.clearMyRating).mockResolvedValue(cleared)
    const onChange = open(recipe({ rating: [{ user: 1, rating: 3.75 }] }))

    expect((await screen.findByRole('slider')).getAttribute('aria-valuenow')).toBe('3.75')
    fireEvent.click(screen.getByRole('button', { name: 'Entfernen' }))
    await waitFor(() => expect(foodly.clearMyRating).toHaveBeenCalledWith(5))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(cleared))
  })

  it('disables the slider while the current user is unknown', async () => {
    currentUser.id = null
    open(recipe())
    expect((await screen.findByRole('slider')).hasAttribute('data-disabled')).toBe(true)
  })

  it('shows a failed write inline and falls back to the saved value', async () => {
    vi.mocked(foodly.setMyRating).mockRejectedValue(new Error('kaputt'))
    open(recipe({ rating: [{ user: 1, rating: 2 }] }))
    await screen.findByText('Deine Bewertung')
    fireEvent.keyDown(thumb(), { key: 'ArrowRight' })
    expect((await screen.findByRole('alert')).textContent).toBe('kaputt')
    expect(thumb().getAttribute('aria-valuenow')).toBe('2')
  })

  it.each([
    ['an Error without message', new Error('')],
    ['a non-Error rejection', { status: 500 }],
  ])('announces a fallback for %s', async (_name, reason) => {
    vi.mocked(foodly.setMyRating).mockRejectedValue(reason)
    open(recipe({ rating: [{ user: 1, rating: 2 }] }))
    await screen.findByText('Deine Bewertung')
    fireEvent.keyDown(thumb(), { key: 'ArrowRight' })
    expect((await screen.findByRole('alert')).textContent).toBe('Bewertung konnte nicht gespeichert werden')
  })

  it('keeps average and raters in collaborative mode next to the editable row', async () => {
    open(
      recipe({
        editors: [2],
        rating: [
          { user: 1, rating: 4 },
          { user: 2, rating: 2 },
        ],
      }),
    )
    expect(await screen.findByText('Durchschnitt')).toBeTruthy()
    expect(screen.getByText('Deine Bewertung')).toBeTruthy()
    expect(screen.getByText('User 2')).toBeTruthy()
    expect(thumb().getAttribute('aria-valuenow')).toBe('4')
  })

  it('shows quarter ratings with two decimals and the average with one', async () => {
    open(
      recipe({
        editors: [2],
        rating: [
          { user: 1, rating: 4.25 },
          { user: 2, rating: 4.5 },
        ],
      }),
    )
    const panel = await screen.findByRole('dialog')
    // Average 4.375 is rounded to 4.4 by averageRating.
    expect(within(panel).getAllByText('4,4').length).toBeGreaterThan(0)
    expect(within(panel).getAllByText('4,25').length).toBe(2)
    expect(within(panel).getByText('4,5')).toBeTruthy()
  })

  it('gives the slider a 40 px track area and colours the range like the stars', async () => {
    open(recipe({ rating: [{ user: 1, rating: 3 }] }))
    await screen.findByText('Deine Bewertung')
    expect(sliderRoot().classList.contains('h-10')).toBe(true)
    const box = sliderRoot().parentElement!.className.split(/\s+/)
    expect(box).toEqual(
      expect.arrayContaining(['[&_[data-slot=slider-range]]:bg-star', '[&_[role=slider]]:touch:after:-inset-3']),
    )
  })

  it('keeps Entfernen disabled while unrated', async () => {
    open(recipe())
    expect(((await screen.findByRole('button', { name: 'Entfernen' })) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows a failed removal inline', async () => {
    vi.mocked(foodly.clearMyRating).mockRejectedValueOnce(new Error('kaputt'))
    open(recipe({ rating: [{ user: 1, rating: 3 }] }))
    fireEvent.click(await screen.findByRole('button', { name: 'Entfernen' }))
    expect((await screen.findByRole('alert')).textContent).toBe('kaputt')
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Entfernen' }) as HTMLButtonElement).disabled).toBe(false),
    )
  })

  it('labels the trigger with the current value', () => {
    render(<Rating recipe={recipe({ rating: [{ user: 1, rating: 4 }] })} />)
    expect(screen.getByRole('button', { name: 'Bewertung 4,0 von 5' })).toBeTruthy()
  })

  it('shows one star and the value on the trigger, and a click opens the popover', async () => {
    render(
      <Rating
        recipe={recipe({
          rating: [
            { user: 1, rating: 4 },
            { user: 2, rating: 5 },
          ],
          editors: [2],
        })}
      />,
    )
    const trigger = screen.getByRole('button', { name: /^Bewertung .* von 5$/ })
    // One star: StarMeter draws its base and fill as two SVGs; the five-star bar drew ten.
    expect(trigger.querySelectorAll('svg')).toHaveLength(2)
    expect(trigger.textContent).toMatch(/^\d,\d$/)
    fireEvent.click(trigger)
    expect(await screen.findByRole('dialog', { name: 'Bewertung' })).toBeTruthy()
  })

  it('shows one empty star and „Bewerten“ while unrated', () => {
    render(<Rating recipe={recipe()} />)
    const trigger = screen.getByRole('button', { name: 'Bewerten' })
    expect(trigger.querySelectorAll('svg')).toHaveLength(2)
    expect(trigger.textContent).toBe('Bewerten')
  })

  it('shows average and rater values with a decimal comma', async () => {
    open(
      recipe({
        editors: [2],
        rating: [
          { user: 1, rating: 4 },
          { user: 2, rating: 5 },
        ],
      }),
    )
    // The trigger shows the average too; check the popover's own rows (the own rating sits on the slider).
    const panel = await screen.findByRole('dialog')
    expect(within(panel).getByText('4,5')).toBeTruthy()
    expect(within(panel).getAllByText('4,0')).toHaveLength(2)
    expect(within(panel).getByText('5,0')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\d\.\d/)
  })

  it('omits the average row in collaborative mode without ratings', async () => {
    open(recipe({ editors: [2] }))
    await screen.findByText('Deine Bewertung')
    expect(screen.queryByText('Durchschnitt')).toBeNull()
  })

  it('keeps the desktop trigger compact and grows it only below the breakpoint', () => {
    render(<Rating recipe={recipe()} />)
    const trigger = screen.getByRole('button', { name: /Bewert/ })
    // Exact tokens: jsdom applies no CSS, and the prefixed classes contain the bare ones as substrings.
    for (const token of ['px-1.5', 'py-0.5', 'phone:min-h-10', 'phone:-my-2']) {
      expect(trigger.classList.contains(token)).toBe(true)
    }
    expect(trigger.classList.contains('min-h-10')).toBe(false)
  })

  it('gives the trigger the 3 px focus ring in full --ring (#90/#95)', () => {
    render(<Rating recipe={recipe()} />)
    const classes = screen.getByRole('button', { name: /Bewert/ }).className.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['focus-visible:ring-[3px]', 'focus-visible:ring-ring']))
    expect(classes).not.toContain('focus-visible:ring-2')
  })

  it("names the desktop popover 'Bewertung'", async () => {
    open(recipe())
    const panel = await screen.findByRole('dialog', { name: 'Bewertung' })
    expect(panel.getAttribute('data-slot')).toBe('popover-content')
  })
})

describe('Rating on a phone', () => {
  beforeEach(() => setViewport(375))
  afterEach(() => setViewport(1024))

  it('opens a bottom sheet with title and close button, and returns focus on close', async () => {
    render(<Rating recipe={recipe()} />)
    // Grabbed before opening: the modal sheet hides everything else from the accessibility tree.
    const trigger = screen.getByRole('button', { name: 'Bewerten' })
    fireEvent.click(trigger)

    const sheet = await screen.findByRole('dialog', { name: 'Bewertung' })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Schließen' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Bewertung' })).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  it('does not drag the sheet with the slider (#655)', async () => {
    open(recipe())
    const sheet = await screen.findByRole('dialog', { name: 'Bewertung' })
    expect(within(sheet).getByRole('slider').closest('[data-vaul-no-drag]')).toBeTruthy()
  })

  it('uses the sheet right below the desktop breakpoint', async () => {
    setViewport(760)
    open(recipe())
    expect(await screen.findByRole('dialog', { name: 'Bewertung' })).toBeTruthy()
  })

  it('keeps the popover from the desktop breakpoint up', async () => {
    setViewport(761)
    open(recipe())
    expect((await screen.findByRole('dialog')).getAttribute('data-slot')).toBe('popover-content')
  })

  it('keeps the tap-target classes on the sheet trigger', () => {
    // A different trigger component than on desktop (SheetTrigger), and the rated label.
    render(<Rating recipe={recipe({ rating: [{ user: 1, rating: 4 }] })} />)
    const trigger = screen.getByRole('button', { name: /Bewert/ })
    expect(trigger.classList.contains('phone:min-h-10')).toBe(true)
    expect(trigger.classList.contains('phone:-my-2')).toBe(true)
  })

  it('closes the sheet and keeps the trigger when the viewport grows to desktop', async () => {
    open(recipe())
    await screen.findByRole('dialog', { name: 'Bewertung' })
    setViewport(1024)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // The unmounted modal must not leave the page locked.
    expect(document.body.style.pointerEvents).not.toBe('none')
    fireEvent.click(screen.getByRole('button', { name: 'Bewerten' }))
    expect((await screen.findByRole('dialog')).getAttribute('data-slot')).toBe('popover-content')
  })

  it('rates from the sheet, with a 40 px Entfernen', async () => {
    const updated = recipe({ rating: [{ user: 1, rating: 4.75 }] })
    vi.mocked(foodly.setMyRating).mockResolvedValue(updated)
    const onChange = open(recipe())
    const sheet = await screen.findByRole('dialog', { name: 'Bewertung' })
    drag(sliderRoot(), x(2), x(4.75))
    await waitFor(() => expect(foodly.setMyRating).toHaveBeenCalledWith(5, 4.75))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(updated))
    expect(within(sheet).getByRole('button', { name: 'Entfernen' }).className).toContain('h-10')
  })

  it('shows a failed write inside the sheet', async () => {
    vi.mocked(foodly.setMyRating).mockRejectedValue(new Error('kaputt'))
    open(recipe())
    const sheet = await screen.findByRole('dialog', { name: 'Bewertung' })
    drag(sliderRoot(), x(2))
    expect(await within(sheet).findByText('kaputt')).toBeTruthy()
  })

  it('shows the shared collaborative content in the sheet', async () => {
    open(
      recipe({
        editors: [2],
        rating: [
          { user: 1, rating: 4 },
          { user: 2, rating: 2 },
        ],
      }),
    )
    const sheet = await screen.findByRole('dialog', { name: 'Bewertung' })
    expect(within(sheet).getByText('Durchschnitt')).toBeTruthy()
    expect(within(sheet).getByText('3,0')).toBeTruthy()
    expect(within(sheet).getByText('Bearbeiter')).toBeTruthy()
    expect(within(sheet).getByText('User 2')).toBeTruthy()
  })
})
