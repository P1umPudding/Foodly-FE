import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router'
import { Button, TooltipProvider, toast } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CookMode } from './CookMode'
import { ApiError, foodly } from '../api'
import { NetworkError } from '../api/http'
import { AppToaster } from '../components/shell/AppToaster'
import { BareLayout } from '../components/shell/BareLayout'
import { TimerProvider, useTimers } from '../timers/TimerProvider'
import type { Recipe, Section } from '../api/protocol'

let currentUserId = 1
vi.mock('../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useCurrentUserId: () => currentUserId,
}))

function section(id: number, name: string | null, steps: string[]): Section {
  return { id, name, ingredients: [], steps }
}

function recipe(sections: Section[], over: Partial<Recipe> = {}): Recipe {
  return {
    id: 5,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    name: 'Lasagne',
    tags: [],
    source: null,
    rating: [],
    time: null,
    workMinutes: null,
    overallMinutes: null,
    sizeNumber: 4,
    sizeText: null,
    notes: [],
    mainImage: null,
    images: [],
    sections,
    ...over,
  }
}

const TWO_SECTIONS = [
  section(1, 'Soße', ['Zwiebeln hacken', 'Anbraten', '20 Minuten köcheln']),
  section(2, 'Teig', ['Mehl sieben', 'Kneten']),
]

function Probe() {
  const { pathname, search } = useLocation()
  return (
    <p data-testid="location" data-navigation={useNavigationType()}>
      {pathname + search}
    </p>
  )
}

function TimerLabels() {
  const { timers } = useTimers()
  return <p data-testid="timers">{timers.map((t) => `${t.label}=${t.durationMs} ${t.status}`).join('|')}</p>
}

// `entries`: the history before cook mode, if any; the last entry is the cook page.
function renderCook(cookPath = '/recipes/5/cook', entries: string[] = []) {
  return render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={[...entries, cookPath]} initialIndex={entries.length}>
        <TimerProvider userId={1}>
          <Routes>
            <Route element={<BareLayout />}>
              <Route path="/recipes/:id/cook" element={<CookMode />} />
            </Route>
            <Route path="*" element={<Probe />} />
          </Routes>
          <TimerLabels />
          <AppToaster />
        </TimerProvider>
      </MemoryRouter>
    </TooltipProvider>,
  )
}

const location = () => screen.getByTestId('location').textContent
const subtitle = () => screen.getByText(/Schritt \d+ von \d+$/).textContent
const next = () => screen.getByRole('button', { name: 'Weiter' })
const back = () => screen.getByRole('button', { name: 'Zurück' })

beforeEach(() => {
  currentUserId = 1
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  document.title = ''
})

describe('CookMode', () => {
  // #307: the ✕ gets 40 px on touch; the mouse size (size-9 from size="icon") stays.
  it('gives the close button a 40 px tap area on touch only', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    const cls = (await screen.findByRole('button', { name: 'Koch-Modus beenden' })).className.split(/\s+/)
    expect(cls).toEqual(expect.arrayContaining(['size-9', 'touch:size-10']))
    expect(cls).not.toContain('size-10')
  })

  it('counts steps across sections and names the section', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    expect(await screen.findByText('Zwiebeln hacken')).toBeTruthy()
    expect(subtitle()).toBe('Soße · Schritt 1 von 5')
    fireEvent.click(next())
    fireEvent.click(next())
    // Step 3: "Danach" announces the second section.
    expect(screen.getByText('Danach').parentElement?.textContent).toContain('DanachTeig · Mehl sieben')
    fireEvent.click(next())
    expect(subtitle()).toBe('Teig · Schritt 4 von 5')
    expect(screen.getByRole('progressbar', { name: 'Fortschritt' }).getAttribute('aria-valuenow')).toBe('4')
  })

  it('pages with the buttons and the arrow keys; Zurück is disabled first, Fertig replaces Weiter last', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
    expect((back() as HTMLButtonElement).disabled).toBe(true)

    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(subtitle()).toContain('Schritt 2 von 5')
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(subtitle()).toContain('Schritt 1 von 5')
    // Not below the first step.
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(subtitle()).toContain('Schritt 1 von 5')

    for (let i = 0; i < 4; i++) fireEvent.click(next())
    expect(subtitle()).toContain('Schritt 5 von 5')
    expect(screen.queryByRole('button', { name: 'Weiter' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Fertig' })).toBeTruthy()
    expect(screen.queryByText('Danach')).toBeNull()
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(subtitle()).toContain('Schritt 5 von 5')

    fireEvent.click(back())
    expect(subtitle()).toContain('Schritt 4 von 5')
  })

  it('ignores the keys while typing', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook('/recipes/5/cook', ['/recipes/5'])
    await screen.findByText('Zwiebeln hacken')
    const input = document.createElement('input')
    document.body.appendChild(input)
    try {
      fireEvent.keyDown(input, { key: 'ArrowRight' })
      fireEvent.keyDown(input, { key: 'Escape' })
      expect(subtitle()).toContain('Schritt 1 von 5')
      expect(screen.queryByTestId('location')).toBeNull()
    } finally {
      input.remove()
    }
  })

  it.each(['altKey', 'ctrlKey', 'metaKey', 'shiftKey'])('ignores the keys with %s', async (modifier) => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook('/recipes/5/cook', ['/recipes/5'])
    await screen.findByText('Zwiebeln hacken')
    fireEvent.keyDown(document.body, { key: 'ArrowRight', [modifier]: true })
    fireEvent.keyDown(document.body, { key: 'Escape', [modifier]: true })
    expect(subtitle()).toContain('Schritt 1 von 5')
    expect(screen.queryByTestId('location')).toBeNull()
  })

  it('leaves Escape to the open timer panel', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook('/recipes/5/cook', ['/recipes/5'])
    await screen.findByText('Zwiebeln hacken')
    fireEvent.click(screen.getByRole('button', { name: 'Timer' }))
    await screen.findByRole('dialog', { name: 'Timer' })
    // The panel is non-modal: keys outside it must not page or leave either.
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(subtitle()).toContain('Schritt 1 von 5')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Timer' })).toBeNull())
    expect(screen.queryByTestId('location')).toBeNull()
  })

  it('ignores arrow keys before the steps have loaded', async () => {
    let resolve: (r: Recipe) => void = () => {}
    vi.spyOn(foodly, 'getRecipe').mockReturnValue(new Promise<Recipe>((r) => (resolve = r)))
    renderCook()
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    await act(async () => resolve(recipe(TWO_SECTIONS)))
    expect(subtitle()).toBe('Soße · Schritt 1 von 5')
  })

  it('moves focus to Weiter when Zurück reaches the first step', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
    fireEvent.click(next())
    back().focus()
    fireEvent.click(back())
    expect(document.activeElement).toBe(next())
  })

  it('moves focus to Weiter when ← reaches the first step from a focused Zurück', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
    fireEvent.click(next())
    back().focus()
    fireEvent.keyDown(back(), { key: 'ArrowLeft' })
    expect(subtitle()).toContain('Schritt 1 von 5')
    expect(document.activeElement).toBe(next())
  })

  it('announces the step as one string', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
    fireEvent.click(next())
    expect(screen.getByTestId('step-announcement').textContent).toBe('Schritt 2 von 5: Anbraten')
  })

  it('keeps focus on the primary button when Weiter turns into Fertig', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe([section(1, null, ['a', 'b'])]))
    renderCook()
    await screen.findByText('a')
    const primary = next()
    primary.focus()
    fireEvent.click(primary)
    expect(primary.textContent).toBe('Fertig')
    expect(document.activeElement).toBe(primary)
  })

  describe('leaving', () => {
    const leave = {
      Escape: () => fireEvent.keyDown(document.body, { key: 'Escape' }),
      '✕': () => fireEvent.click(screen.getByRole('button', { name: 'Koch-Modus beenden' })),
      Fertig: () => {
        for (let i = 0; i < 4; i++) fireEvent.click(next())
        fireEvent.click(screen.getByRole('button', { name: 'Fertig' }))
      },
    }

    it.each(Object.keys(leave) as Array<keyof typeof leave>)('%s goes back with in-app history', async (way) => {
      vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
      renderCook('/recipes/5/cook?servings=4', ['/recipes?q=x'])
      await screen.findByText('Zwiebeln hacken')
      leave[way]()
      expect(location()).toBe('/recipes?q=x')
    })

    it.each(Object.keys(leave) as Array<keyof typeof leave>)(
      '%s opens the recipe with its size without history',
      async (way) => {
        vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
        renderCook('/recipes/5/cook?servings=4&foo=1')
        await screen.findByText('Zwiebeln hacken')
        leave[way]()
        expect(location()).toBe('/recipes/5?servings=4')
        // Replaces cook mode, so Back doesn't return to it.
        expect(screen.getByTestId('location').dataset.navigation).toBe('REPLACE')
      },
    )
  })

  it('creates a paused timer labelled with the recipe and step with the chip duration, next to a visible timer button (#753)', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
    expect(screen.getByRole('button', { name: 'Timer' })).toBeTruthy()
    fireEvent.click(next())
    fireEvent.click(next())
    fireEvent.click(screen.getByRole('button', { name: /^Timer:/ }))
    expect(screen.getByTestId('timers').textContent).toBe('Lasagne · Schritt 3=1200000 paused')
  })

  it('shows "x / y" instead of dots above 12 steps', async () => {
    const steps = Array.from({ length: 13 }, (_, i) => `Schritt-Text ${i + 1}`)
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe([section(1, null, steps)]))
    renderCook()
    await screen.findByText('Schritt-Text 1')
    expect(screen.getByText('1 / 13')).toBeTruthy()
    expect(screen.queryByTestId('step-dots')).toBeNull()
    expect(subtitle()).toBe('Schritt 1 von 13')
  })

  it('shows dots up to 12 steps', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
    expect(screen.getByTestId('step-dots').children).toHaveLength(5)
    expect(screen.queryByText('1 / 5')).toBeNull()
  })

  it('names the page after the recipe', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
    expect(document.title).toBe('Kochen: Lasagne · Foodly')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Lasagne')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Schritt 1')
  })

  it('names page and timer by the tag name, never a variant id (#766)', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS, { name: 'Lasagne {Vegan~fluent:1f331}' }))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
    expect(document.title).toBe('Kochen: Lasagne Vegan · Foodly')
    fireEvent.click(next())
    fireEvent.click(next())
    fireEvent.click(screen.getByRole('button', { name: /^Timer:/ }))
    expect(screen.getByTestId('timers').textContent).toBe('Lasagne Vegan · Schritt 3=1200000 paused')
  })

  it('shows a step skeleton while loading', () => {
    vi.spyOn(foodly, 'getRecipe').mockReturnValue(new Promise(() => {}))
    renderCook()
    expect(screen.getByTestId('cook-skeleton')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Koch-Modus beenden' })).toBeTruthy()
  })

  it('offers a retry and the way to the recipe on an error', async () => {
    const getRecipe = vi.spyOn(foodly, 'getRecipe').mockRejectedValueOnce(new Error('boom'))
    renderCook('/recipes/5/cook?factor=2')
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByRole('link', { name: 'Zum Rezept' }).getAttribute('href')).toBe('/recipes/5?factor=2')
    getRecipe.mockResolvedValue(recipe(TWO_SECTIONS))
    fireEvent.click(within(alert).getByRole('button', { name: 'Erneut versuchen' }))
    expect(await screen.findByText('Zwiebeln hacken')).toBeTruthy()
  })

  it('shows "Kein Zugriff" on a 403 and leaves for the list without history', async () => {
    vi.spyOn(foodly, 'getRecipe').mockRejectedValue(new ApiError('Forbidden', 403))
    renderCook()
    expect(await screen.findByText('Kein Zugriff')).toBeTruthy()
    expect(screen.getByText('Dieses Rezept wurde nicht mit dir geteilt.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Zum Rezept' })).toBeNull()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Kochen')
    expect(screen.getByRole('button', { name: 'Koch-Modus beenden' })).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Zur Liste' }))
    expect(location()).toBe('/recipes')
    expect(screen.getByTestId('location').dataset.navigation).toBe('REPLACE')
  })

  it.each([new ApiError('Not Found', 404), new NetworkError(new TypeError('Failed to fetch'))])(
    'keeps the retry and the way to the recipe for %s',
    async (error) => {
      vi.spyOn(foodly, 'getRecipe').mockRejectedValue(error)
      renderCook()
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toContain('Rezept konnte nicht geladen werden')
      expect(within(alert).getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy()
      expect(within(alert).getByRole('link', { name: 'Zum Rezept' })).toBeTruthy()
      expect(screen.queryByText('Kein Zugriff')).toBeNull()
    },
  )

  it('shows an empty state without steps, without bar and footer', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe([section(1, 'A', [])]))
    renderCook()
    expect(await screen.findByText('Dieses Rezept hat noch keine Schritte.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Zum Rezept' }).getAttribute('href')).toBe('/recipes/5')
    expect(screen.getByRole('link', { name: 'Bearbeiten' }).getAttribute('href')).toBe('/recipes/5/edit')
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Weiter' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Zurück' })).toBeNull()
  })

  it('offers no "Bearbeiten" to a viewer', async () => {
    currentUserId = 2
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe([]))
    renderCook()
    await screen.findByText('Dieses Rezept hat noch keine Schritte.')
    expect(screen.queryByRole('link', { name: 'Bearbeiten' })).toBeNull()
  })

  it('keeps a toast across the way into cook mode', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    render(
      <TooltipProvider>
        <MemoryRouter useTransitions={false} initialEntries={['/recipes/5']}>
          <TimerProvider userId={1}>
            <Routes>
              <Route element={<BareLayout />}>
                <Route path="/recipes/:id/cook" element={<CookMode />} />
              </Route>
              <Route path="*" element={<CookLink />} />
            </Routes>
            <AppToaster />
          </TimerProvider>
        </MemoryRouter>
      </TooltipProvider>,
    )
    act(() => {
      toast('Timer „Nudeln“ abgelaufen', { duration: Infinity })
    })
    expect(await screen.findByText('Timer „Nudeln“ abgelaufen')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'cook' }))
    await screen.findByText('Zwiebeln hacken')
    expect(screen.getByText('Timer „Nudeln“ abgelaufen')).toBeTruthy()
    act(() => {
      toast.dismiss()
    })
  })
})

function CookLink() {
  const navigate = useNavigate()
  return <Button onClick={() => void navigate('/recipes/5/cook')}>cook</Button>
}

describe('CookMode wake lock', () => {
  const release = vi.fn(() => Promise.resolve())
  const request = vi.fn(() => Promise.resolve({ release }))

  beforeEach(() => {
    release.mockClear()
    request.mockClear()
    // Before render: useWakeLock reads `'wakeLock' in navigator` while rendering.
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
  })

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock')
  })

  it('takes the lock on opening and releases it on leaving', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    const { unmount } = renderCook()
    await screen.findByText('Zwiebeln hacken')
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'))
    expect(release).not.toHaveBeenCalled()
    unmount()
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('releases the lock when cook mode is left', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook('/recipes/5/cook', ['/recipes/5'])
    await screen.findByText('Zwiebeln hacken')
    await waitFor(() => expect(request).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Koch-Modus beenden' }))
    expect(location()).toBe('/recipes/5')
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('releases the lock with the switch', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
    await waitFor(() => expect(request).toHaveBeenCalled())
    const toggle = screen.getByRole('button', { name: 'Bildschirm anlassen' })
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(toggle)
    expect(release).toHaveBeenCalledTimes(1)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
  })
})

describe('CookMode without the Wake Lock API', () => {
  it('hides the switch', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
    expect(screen.queryByRole('button', { name: 'Bildschirm anlassen' })).toBeNull()
  })
})

describe('CookMode paging by swipe and „Danach“ (#780)', () => {
  const area = () => screen.getByRole('main')
  // A touch from (200, 300) to (200 + dx, 300 + dy) on `target` (default: the step area).
  const swipe = (dx: number, dy = 0, { pointerType = 'touch', target = area() as HTMLElement } = {}) => {
    const at = (x: number, y: number) => ({ pointerId: 1, pointerType, isPrimary: true, clientX: x, clientY: y })
    fireEvent.pointerDown(target, at(200, 300))
    fireEvent.pointerUp(target, at(200 + dx, 300 + dy))
  }
  const openCook = async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe(TWO_SECTIONS))
    renderCook()
    await screen.findByText('Zwiebeln hacken')
  }

  it('swipes left to the next step and right back; the step area keeps vertical scrolling', async () => {
    await openCook()
    expect(area().className).toContain('touch-pan-y')
    swipe(-80)
    expect(subtitle()).toBe('Soße · Schritt 2 von 5')
    swipe(-80, 20)
    expect(subtitle()).toBe('Soße · Schritt 3 von 5')
    swipe(90)
    expect(subtitle()).toBe('Soße · Schritt 2 von 5')
  })

  it('stays on the first and the last step', async () => {
    await openCook()
    swipe(80)
    expect(subtitle()).toBe('Soße · Schritt 1 von 5')
    for (let i = 0; i < 6; i++) swipe(-80)
    expect(subtitle()).toBe('Teig · Schritt 5 von 5')
  })

  it('ignores short and mostly vertical moves, the mouse and a cancelled touch', async () => {
    await openCook()
    swipe(-40)
    swipe(-80, 70)
    swipe(-80, 0, { pointerType: 'mouse' })
    fireEvent.pointerDown(area(), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 200, clientY: 300 })
    fireEvent.pointerCancel(area(), { pointerId: 1, pointerType: 'touch', isPrimary: true })
    fireEvent.pointerUp(area(), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 100, clientY: 300 })
    expect(subtitle()).toBe('Soße · Schritt 1 von 5')
  })

  it('pages on with a tap on „Danach“, a focusable button named after where it leads', async () => {
    await openCook()
    const after = screen.getByRole('button', { name: /^Weiter zu Schritt 2:\s*Danach\s*Anbraten$/ })
    after.focus()
    expect(document.activeElement).toBe(after)
    fireEvent.click(after)
    expect(subtitle()).toBe('Soße · Schritt 2 von 5')
    // The preview it was is gone: focus moves on to „Weiter“.
    expect(document.activeElement).toBe(next())
  })

  it('keeps the time chip’s tap, and a swipe that starts on it does not start it', async () => {
    vi.spyOn(foodly, 'getRecipe').mockResolvedValue(recipe([section(1, null, ['20 Minuten köcheln', 'Abgießen'])]))
    renderCook()
    const chip = await screen.findByRole('button', { name: /^Timer(?: starten)?:/ })
    // A right swipe on step 1 pages nowhere, so the chip stays mounted; the browser may still make a click from the
    // swipe's touch (detail 1): swallowed.
    swipe(80, 0, { target: chip })
    fireEvent.click(chip, { detail: 1 })
    expect(subtitle()).toBe('Schritt 1 von 2')
    expect(screen.getByTestId('timers').textContent).toBe('')

    // A plain tap (no move) still creates its timer.
    fireEvent.pointerDown(chip, { pointerId: 2, pointerType: 'touch', isPrimary: true, clientX: 10, clientY: 10 })
    fireEvent.pointerUp(chip, { pointerId: 2, pointerType: 'touch', isPrimary: true, clientX: 12, clientY: 11 })
    fireEvent.click(chip, { detail: 1 })
    expect(screen.getByTestId('timers').textContent).toContain('Lasagne · Schritt 1')
  })

  it('moves focus from a time chip to „Weiter“ when ←/→ page', async () => {
    await openCook()
    fireEvent.click(next())
    fireEvent.click(next())
    screen.getByRole('button', { name: /^Timer(?: starten)?:/ }).focus()
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(subtitle()).toBe('Teig · Schritt 4 von 5')
    expect(document.activeElement).toBe(next())
  })

  it('lets a keyboard click through right after a swipe', async () => {
    await openCook()
    swipe(-80)
    // Enter on a button clicks with detail 0.
    fireEvent.click(screen.getByRole('button', { name: /^Weiter zu Schritt 3/ }))
    expect(subtitle()).toBe('Soße · Schritt 3 von 5')
  })

  it('does not page from a touch that starts while the timer panel is open', async () => {
    await openCook()
    fireEvent.click(screen.getByRole('button', { name: 'Timer' }))
    await screen.findByRole('dialog', { name: 'Timer' })
    swipe(-80)
    expect(subtitle()).toBe('Soße · Schritt 1 von 5')
  })

  it('slides the new step in from the side it came from, only without reduced motion', async () => {
    await openCook()
    expect(screen.getByTestId('cook-step').className).not.toContain('animate')
    swipe(-80)
    expect(screen.getByTestId('cook-step').className).toContain('motion-safe:animate-step-from-right')
    fireEvent.click(back())
    expect(screen.getByTestId('cook-step').className).toContain('motion-safe:animate-step-from-left')
  })
})
