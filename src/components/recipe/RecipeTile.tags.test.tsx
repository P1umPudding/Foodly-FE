// The tile's tag badge (#691).
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeTile } from './RecipeTile'
import type { Recipe, Tag } from '../../api/protocol'

const tags = vi.hoisted(() => ({
  byId: {} as Record<string, Tag>,
}))
const icons = vi.hoisted(() => ({ state: {} as Record<string, string | null | undefined> }))
vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useUser: () => undefined,
  useTags: () => tags,
}))
vi.mock('../../hooks/useTagIcon', () => ({
  useTagIcon: (tag: Tag) => icons.state[tag.id] ?? null,
  useTagIconState: (tag: Tag) => icons.state[tag.id],
}))

const symbol = (id: string, icon = 'fluent:1f331'): Tag => ({ id, icon })
const text = (id: string): Tag => ({ id })
tags.byId = Object.fromEntries(
  [
    symbol('Vegan', 'lucide:leaf'),
    symbol('Schnell'),
    symbol('Dessert'),
    symbol('Scharf'),
    text('Backen'),
    text('Salat'),
  ].map((t) => [t.id, t]),
)

const base: Recipe = {
  id: 7,
  owner: 1,
  editors: [],
  viewers: [],
  createdAt: null,
  updatedAt: null,
  myAccessSince: null,
  name: 'Linsensuppe',
  tags: [],
  source: null,
  rating: [],
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: null,
  sizeText: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [],
}
const photo = { id: 1, hash: 'ab12', name: null }

function renderTile(recipe: Recipe) {
  return render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<RecipeTile recipe={recipe} />} />
          <Route path="/recipes/:id" element={<h1>Rezeptseite</h1>} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  )
}

const badge = () => screen.getByTestId('tile-tag-badge')

afterEach(() => {
  icons.state = {}
})

describe('RecipeTile tag badge', () => {
  it('shows the symbols and „+n“ on a photo, a line symbol white on the dark ground, an emoji in its colours', () => {
    icons.state = { Vegan: '/l.svg#i-leaf', Schnell: '/schnell.svg', Dessert: '/dessert.svg', Scharf: '/scharf.svg' }
    renderTile({ ...base, mainImage: photo, tags: ['Vegan', 'Salat', 'Schnell', 'Dessert', 'Scharf'] })
    const symbols = within(badge()).getAllByRole('img')
    expect(symbols.map((s) => s.getAttribute('aria-label'))).toEqual(['Vegan', 'Schnell'])
    expect(symbols[0].querySelector('svg')?.getAttribute('class')).toContain('text-white')
    expect(symbols[1].querySelector('img')?.className).toBe('size-[13px]')
    expect(within(badge()).getByText('3 weitere Tags')).toBeTruthy()
    expect(badge().className).toEqual(expect.stringContaining('absolute'))
    expect(badge().className).toContain('bg-[rgb(60_60_60/0.45)]')
    // Outside the <img> (the photo's hover zoom doesn't move it), placed on the tile, after the name for screen readers.
    expect(badge().closest('img')).toBeNull()
    expect(badge().parentElement).toBe(screen.getByRole('link'))
    expect(screen.getByRole('link').className).toContain('relative')
    expect(screen.getByRole('link').textContent!.indexOf('Linsensuppe')).toBe(0)
  })

  it('shows the first text tag and „+n“ when no tag has a symbol', () => {
    renderTile({ ...base, mainImage: photo, tags: ['Backen', 'Salat'] })
    expect(badge().textContent).toBe('Backen+11 weitere Tags')
    expect(within(badge()).queryByRole('img')).toBeNull()
  })

  it('also sits on the typographic tile without a photo', () => {
    icons.state = { Vegan: '/vegan.svg' }
    renderTile({ ...base, tags: ['Vegan'] })
    screen.getByTestId('tile-type-name')
    expect(within(badge()).getByRole('img', { name: 'Vegan' })).toBeTruthy()
  })

  it('is not there without tags', () => {
    renderTile({ ...base, mainImage: photo })
    expect(screen.queryByTestId('tile-tag-badge')).toBeNull()
  })

  it('takes no taps: a click on the tile still opens the recipe', () => {
    renderTile({ ...base, tags: ['Backen'] })
    expect(badge().className).toContain('pointer-events-none')
    fireEvent.click(screen.getByRole('link'))
    screen.getByRole('heading', { name: 'Rezeptseite' })
  })

  it('keeps a loading symbol’s slot and shows a failed one as its name', () => {
    icons.state = { Vegan: undefined, Schnell: null }
    renderTile({ ...base, tags: ['Vegan', 'Schnell'] })
    const loading = within(badge()).getByRole('img', { name: 'Vegan' })
    expect(loading.querySelector('img')).toBeNull()
    expect(badge().textContent).toBe('Schnell')
  })

  it('fades the text tag only when it overflows', () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(40)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(64)
    const { unmount } = renderTile({ ...base, tags: ['Backen'] })
    expect(within(badge()).getByText('Backen').className).not.toContain('mask-image')
    unmount()
    scroll.mockReturnValue(90)
    renderTile({ ...base, tags: ['Hauptgerichte vom Grill'] })
    expect(within(badge()).getByText('Hauptgerichte vom Grill').className).toContain('mask-image')
    vi.restoreAllMocks()
  })
})
