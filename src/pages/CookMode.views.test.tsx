import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CookMode } from './CookMode'
import { foodly } from '../api'
import { BareLayout } from '../components/shell/BareLayout'
import { setCookView, setTextSize } from '../cook/settings'
import { TimerProvider, useTimers } from '../timers/TimerProvider'
import { setViewport } from '../test/viewport'
import type { Recipe, RecipeIngredient } from '../api/protocol'

// #894: the footer under the instructions only, „Ganze Anleitung“, the size of the step text.
vi.mock('../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useCurrentUserId: () => 1,
}))

const ing = (id: number, text: string): RecipeIngredient => ({
  id,
  ingredient: null,
  text,
  displayName: null,
  amount: null,
  amountPrefix: null,
  unit: null,
})

const RECIPE: Recipe = {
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
  sizeText: 'Portionen',
  notes: [],
  mainImage: null,
  images: [],
  sections: [
    { id: 1, name: 'Soße', steps: ['Zwiebeln hacken', '20 Minuten köcheln'], ingredients: [ing(11, 'Tomaten')] },
    { id: 2, name: 'Teig', steps: ['Mehl sieben'], ingredients: [ing(21, 'Mehl')] },
  ],
}

function Timers() {
  return <p data-testid="timers">{useTimers().timers.map((t) => t.label)}</p>
}

async function openCook(over: Partial<Recipe> = {}) {
  vi.spyOn(foodly, 'getRecipe').mockResolvedValue({ ...RECIPE, ...over })
  const view = render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={['/recipes/5/cook']}>
        <TimerProvider userId={1}>
          <Routes>
            <Route element={<BareLayout />}>
              <Route path="/recipes/:id/cook" element={<CookMode />} />
            </Route>
            <Route path="*" element={<p>Rezeptseite</p>} />
          </Routes>
          <Timers />
        </TimerProvider>
      </MemoryRouter>
    </TooltipProvider>,
  )
  await screen.findByText('Zwiebeln hacken')
  return view
}

const footer = () => screen.queryByRole('contentinfo')
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const show = (name: 'Schrittweise' | 'Ganze Anleitung') => fireEvent.click(screen.getByRole('radio', { name }))
const stepText = (text: string) => screen.getByText(text).className
const headings = () =>
  within(screen.getByRole('main'))
    .getAllByRole('heading')
    .map((h) => h.textContent)

afterEach(() => {
  vi.restoreAllMocks()
  act(() => {
    setCookView('steps')
    setTextSize(2)
  })
  localStorage.clear()
  setViewport(1024)
})

describe('CookMode footer (#894)', () => {
  it('sits beside the ingredient column, not below it', async () => {
    await openCook()
    const column = screen.getByRole('complementary', { name: 'Zutaten' })
    expect(column.nextElementSibling?.contains(footer())).toBe(true)
  })

  it('shows chevrons only, with names; „Fertig“ keeps its text', async () => {
    await openCook()
    expect(button('Zurück').textContent).toBe('')
    expect(button('Weiter').textContent).toBe('')
    fireEvent.click(button('Weiter'))
    fireEvent.click(button('Weiter'))
    expect(button('Fertig').textContent).toBe('Fertig')
  })
})

describe('CookMode focus moved on (#894)', () => {
  it('opens no tooltip, so the first Esc leaves', async () => {
    await openCook()
    fireEvent.click(screen.getByRole('button', { name: /^Weiter zu Schritt 2/ }))
    screen.getByRole('button', { name: /^Weiter zu Schritt 3/ }).focus()
    fireEvent.click(screen.getByRole('button', { name: /^Weiter zu Schritt 3/ }))
    expect(document.activeElement).toBe(button('Fertig'))
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.getByText('Rezeptseite')).toBeTruthy()
  })

  it('names the chevrons in a tooltip on keyboard focus', async () => {
    await openCook()
    act(() => button('Weiter').focus())
    expect((await screen.findByRole('tooltip')).textContent).toBe('Weiter')
  })

  it('goes from the footer to the instructions when that goes away', async () => {
    await openCook()
    button('Weiter').focus()
    show('Ganze Anleitung')
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Ganze Anleitung' }))
  })
})

describe('CookMode without the column (#894)', () => {
  it.each([
    ['below 1024 px', 800, RECIPE.sections],
    ['without ingredients', 1280, RECIPE.sections.map((s) => ({ ...s, ingredients: [] }))],
  ])('%s the footer spans the frame and the page scrolls to the step', async (_name, width, sections) => {
    setViewport(width)
    await openCook({ sections })
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(footer()?.parentElement?.previousElementSibling).toBeNull()

    // Header and bar end at 120 px, every step is 300 px high, larger text makes it 400.
    let scrollY = 0
    let height = 300
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
    vi.spyOn(window, 'scrollBy').mockImplementation(((o: ScrollToOptions) => {
      scrollY += o.top!
    }) as typeof window.scrollBy)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.matches('.sticky')) return new DOMRect(0, 0, 800, 120)
      const index = [...document.querySelectorAll('[data-step]')].indexOf(
        this.matches('[data-section]') ? this.querySelector('[data-step]')! : this,
      )
      return new DOMRect(0, 120 + Math.max(index, 0) * height - scrollY, 800, height)
    })
    fireEvent.click(button('Weiter'))
    show('Ganze Anleitung')
    expect(scrollY).toBe(300 - 16)

    height = 400
    fireEvent.click(button('Schrift vergrößern'))
    expect(scrollY).toBe(400 - 16)

    scrollY = 810
    fireEvent.scroll(window)
    show('Schrittweise')
    expect(scrollY).toBe(0)
    expect(screen.getByText(/Schritt 3 von 3$/)).toBeTruthy()
  })
})

describe('CookMode „Ganze Anleitung“ (#894)', () => {
  it('lists every step by section, each section with its ingredients once, without paging', async () => {
    await openCook()
    show('Ganze Anleitung')
    expect(headings()).toEqual(['Soße', 'Schritt 1', 'Schritt 2', 'Teig', 'Schritt 3'])
    expect(screen.getAllByRole('list', { name: 'Dafür' }).map((l) => l.textContent)).toEqual(['Tomaten', 'Mehl'])
    expect(screen.getByText('3 Schritte')).toBeTruthy()
    expect(footer()).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.queryByText('Danach')).toBeNull()

    // Not prevented: the key stays the browser's. And without the swipe the browser gets all touch gestures.
    expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(true)
    expect(screen.getByRole('main').className).not.toContain('touch-pan-y')
    show('Schrittweise')
    expect(screen.getByText(/Schritt 1 von 3$/)).toBeTruthy()
  })

  it('names no section of a recipe with only one, and counts a single step', async () => {
    await openCook({ sections: [{ ...RECIPE.sections[0], steps: ['Zwiebeln hacken'] }] })
    show('Ganze Anleitung')
    expect(headings()).toEqual(['Schritt 1'])
    expect(screen.getByText('1 Schritt')).toBeTruthy()
  })

  it('ends with „Fertig“, and Esc still closes', async () => {
    const { unmount } = await openCook()
    show('Ganze Anleitung')
    fireEvent.click(button('Fertig'))
    expect(screen.getByText('Rezeptseite')).toBeTruthy()
    unmount()
    await openCook()
    expect(screen.getByText('Mehl sieben')).toBeTruthy()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.getByText('Rezeptseite')).toBeTruthy()
  })

  it('starts timers under the same name as step by step', async () => {
    await openCook()
    show('Ganze Anleitung')
    fireEvent.click(button('Timer: 20 Min.'))
    expect(screen.getByTestId('timers').textContent).toBe('Lasagne · Schritt 2')
  })

  // jsdom has no layout: every step 300 px high below 40 px of heading, scrolling in the area beside the column.
  describe('the step at the top', () => {
    const area = () => screen.getByRole('region', { name: 'Ganze Anleitung' })
    const layout = () =>
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const region = screen.queryByRole('region', { name: 'Ganze Anleitung' })
        if (!region || this === region) return new DOMRect(0, 100, 800, 500)
        const steps = [...region.querySelectorAll('[data-step]')]
        const step = this.matches('[data-section]') ? this.querySelector('[data-step]')! : this
        const top = 100 + 40 + steps.indexOf(step) * 300 - region.scrollTop
        return new DOMRect(0, top - (this === step ? 0 : 20), 800, 300)
      })

    it('is the current one after the switch, and the one shown on the way back', async () => {
      await openCook()
      layout()
      fireEvent.click(button('Weiter'))
      show('Ganze Anleitung')
      expect(area().scrollTop).toBe(340 - 16)
      show('Schrittweise')
      expect(screen.getByText(/Schritt 2 von 3$/)).toBeTruthy()

      show('Ganze Anleitung')
      area().scrollTop = 660
      fireEvent.scroll(area())
      show('Schrittweise')
      expect(screen.getByText(/Schritt 3 von 3$/)).toBeTruthy()
    })

    it('starts a section with its heading, and the first step at the very top', async () => {
      await openCook()
      layout()
      show('Ganze Anleitung')
      expect(area().scrollTop).toBe(0)
      show('Schrittweise')
      fireEvent.click(button('Weiter'))
      fireEvent.click(button('Weiter'))
      show('Ganze Anleitung')
      expect(area().scrollTop).toBe(620 - 16)
    })
  })
})

describe('CookMode text size (#894)', () => {
  it('changes the step text in five sizes, disabled at both ends, with the focus kept', async () => {
    await openCook()
    expect(stepText('Zwiebeln hacken')).toContain('text-[30px]')
    expect(stepText('Zwiebeln hacken')).toContain('leading-[1.3]')
    button('Schrift vergrößern').focus()
    fireEvent.click(button('Schrift vergrößern'))
    expect(document.activeElement).toBe(button('Schrift vergrößern'))
    fireEvent.click(button('Schrift vergrößern'))
    expect(stepText('Zwiebeln hacken')).toContain('text-[42px]')
    expect(button('Schrift vergrößern').disabled).toBe(true)
    expect(document.activeElement).toBe(button('Schrift verkleinern'))
    for (let i = 0; i < 4; i++) fireEvent.click(button('Schrift verkleinern'))
    expect(stepText('Zwiebeln hacken')).toContain('text-[21px]')
    expect(button('Schrift verkleinern').disabled).toBe(true)
  })

  it('holds in both views and for the next recipe', async () => {
    const { unmount } = await openCook()
    fireEvent.click(button('Schrift vergrößern'))
    show('Ganze Anleitung')
    expect(stepText('Zwiebeln hacken')).toContain('text-[24px]')
    unmount()
    await openCook()
    expect(stepText('Zwiebeln hacken')).toContain('text-[24px]')
  })
})
