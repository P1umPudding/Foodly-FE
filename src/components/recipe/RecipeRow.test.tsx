import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { RecipeRow } from './RecipeRow'
import type { Recipe, Tag, UserCategory } from '../../api/protocol'
import { ref } from '../../test/images'

const tags = vi.hoisted(() => ({ byId: {} as Record<string, Tag> }))
// Tag icons: a URL per tag, or undefined (still loading) / null (failed) to test those states.
const icons = vi.hoisted(() => ({ state: {} as Record<string, string | null | undefined> }))
vi.mock('../../hooks/useTagIcon', () => ({
  useTagIcon: (tag: Tag) => icons.state[tag.id] ?? null,
  useTagIconState: (tag: Tag) => icons.state[tag.id],
}))
vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useTags: () => tags,
  useUser: (id: number) => ({ 1: { id: 1, name: 'Ich' }, 2: { id: 2, name: 'Mara' } })[id],
}))

const base: Recipe = {
  id: 1,
  owner: 1,
  editors: [],
  viewers: [2],
  createdAt: null,
  updatedAt: null,
  myAccessSince: null,
  name: 'Shared Dish',
  tags: [],
  source: null,
  rating: [
    { user: 1, rating: 5 },
    { user: 2, rating: 1 },
  ],
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: null,
  sizeText: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [],
}

function renderRow(
  recipe: Recipe,
  {
    compact = false,
    showImages,
    categories,
  }: { compact?: boolean; showImages?: boolean; categories?: UserCategory[] } = {},
) {
  return render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false}>
        <RecipeRow recipe={recipe} compact={compact} showImages={showImages} categories={categories} />
      </MemoryRouter>
    </TooltipProvider>,
  )
}

it('shared recipe shows the own rating, not the average', () => {
  renderRow(base)
  expect(screen.getByText('5,0')).toBeTruthy() // own, not avg (3,0)
})

it('collaborative recipe shows the average with a decimal comma', () => {
  renderRow({
    ...base,
    editors: [2],
    viewers: [],
    rating: [
      { user: 1, rating: 4 },
      { user: 2, rating: 5 },
    ],
  })
  expect(screen.getByText('4,5')).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/\d\.\d/)
})

describe('detailed thumbnail', () => {
  it('without showImages there is no image cell at all', () => {
    const { container } = renderRow({ ...base, mainImage: ref(3) })
    expect(screen.queryByTestId('recipe-thumb')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('.lucide-utensils-crossed')).toBeNull()
  })

  it('REST: a recipe with a main image shows it from the backend in a 48 px cell', () => {
    const { container } = renderRow({ ...base, mainImage: { id: 3, hash: 'ab12', name: null } }, { showImages: true })
    expect(screen.getByTestId('recipe-thumb').className).toMatch(/\bh-12 w-12\b/)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/api/v1/images/ab12')
    expect(container.querySelector('.lucide-utensils-crossed')).toBeNull()
  })

  it('a photo that fails to load looks like no photo', () => {
    const { container } = renderRow({ ...base, mainImage: ref(3) }, { showImages: true })
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('.lucide-utensils-crossed')).toBeTruthy()
  })

  it('a recipe without a photo gets the grey placeholder', () => {
    const { container } = renderRow(base, { showImages: true })
    expect(screen.getByTestId('recipe-thumb').className).toContain('bg-muted')
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('.lucide-utensils-crossed')).toBeTruthy()
  })
})

describe('category dots and tags', () => {
  const cats: UserCategory[] = [
    { id: 1, user: 1, name: 'Pasta', recipes: [1], order: 0, color: '#cc3333', colorLight: null, colorDark: null },
    { id: 2, user: 1, name: 'Schnell', recipes: [1], order: 1, color: '#3366cc', colorLight: null, colorDark: null },
  ]

  it.each([false, true])('compact=%s shows the dots', (compact) => {
    renderRow(base, { compact, categories: cats })
    expect(screen.getByText('Kategorien: Pasta, Schnell')).toBeTruthy()
    expect(screen.getAllByTestId('category-dot')).toHaveLength(2)
  })

  it('without categories shows no dots', () => {
    renderRow(base)
    expect(screen.queryByTestId('category-dot')).toBeNull()
  })

  // #219: 40 px on touch, the mouse height stays (jsdom applies no CSS, so check the tokens).
  it('compact row is 34 px with a mouse and at least 40 px on touch', () => {
    renderRow(base, { compact: true })
    const classes = screen.getByRole('link').className.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['min-h-[34px]', 'touch:min-h-10']))
    expect(classes).not.toContain('min-h-10')
  })
})

describe('RecipeRow · compact name tooltip', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    tags.byId = {}
  })

  it('shows tag names without braces when the name is truncated', async () => {
    tags.byId = { Vegan: { id: 'Vegan', svg: null } }
    // jsdom has no layout: fake an overflowing name so the tooltip attaches.
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(300)
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100)
    renderRow({ ...base, name: 'Spaghetti {Vegan} Bolognese' }, { compact: true })

    fireEvent.focus(screen.getByText('Spaghetti Vegan Bolognese'))
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip.textContent).toBe('Spaghetti Vegan Bolognese')
  })

  it('shows a variant by its name, also without a catalog entry (#766)', async () => {
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(300)
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100)
    renderRow({ ...base, name: 'Spaghetti {!Vegan~fluent:1f331} Bolognese' }, { compact: true })

    fireEvent.focus(screen.getByText('Spaghetti Vegan Bolognese'))
    expect((await screen.findByRole('tooltip')).textContent).toBe('Spaghetti Vegan Bolognese')
  })
})

describe('flat row with one meta line (mockup V3)', () => {
  const timed = { ...base, time: '20 min + Kochzeit 70 min', overallMinutes: 90 }

  it('has no card border and exactly one meta line', () => {
    const { container } = renderRow(timed)
    const link = container.querySelector('a')!
    expect(link.className).not.toMatch(/(^|\s)border(-|\s|$)/)
    expect(screen.getAllByTestId('recipe-meta')).toHaveLength(1)
  })

  it('shows the total time formatted, time before the rating, never the free text', () => {
    renderRow(timed)
    const meta = screen.getByTestId('recipe-meta')
    expect(meta.textContent).toBe('1 h 30 min5,0')
    expect(document.body.textContent).not.toContain('Kochzeit')
  })

  it('no minutes → no time', () => {
    renderRow({ ...base, time: '45 min' })
    expect(screen.queryByTestId('recipe-time')).toBeNull()
  })

  it('own recipe without minutes or rating keeps a one-line meta (rows stay even)', () => {
    renderRow({ ...base, rating: [] })
    const meta = screen.getByTestId('recipe-meta')
    expect(meta.textContent).toBe('')
    expect(meta.className).toContain('h-lh')
  })

  it('a foreign owner not loaded yet shows no "von" and does not crash', () => {
    renderRow({ ...base, owner: 3, viewers: [1] })
    expect(screen.getByTestId('recipe-meta').textContent).not.toContain('von')
  })

  it('names the owner of a foreign recipe only', () => {
    renderRow({ ...base, owner: 2, viewers: [1] })
    expect(screen.getByTestId('recipe-meta').textContent).toContain('von Mara')
    cleanup()
    renderRow(base)
    expect(screen.getByTestId('recipe-meta').textContent).not.toContain('von')
  })

  it('compact: time without clock icon, right side reads tags → access → dots', () => {
    const cats: UserCategory[] = [
      { id: 1, user: 1, name: 'Pasta', recipes: [1], order: 0, color: '#cc3333', colorLight: null, colorDark: null },
    ]
    const { container } = renderRow({ ...timed, tags: ['Vegan'] }, { compact: true, categories: cats })
    expect(screen.getByTestId('recipe-time').textContent).toBe('1 h 30 min')
    expect(container.querySelector('.lucide-clock')).toBeNull()
    const tag = screen.getByText('Vegan')
    const access = screen.getByRole('img', { name: 'geteilt (nur lesen)' })
    const dot = screen.getByTestId('category-dot')
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(tag, access)).toBe(true)
    expect(follows(access, dot)).toBe(true)
  })
})

describe('RecipeRow · tags in lists (#686)', () => {
  const symbol = (id: string): Tag => ({ id, svg: id.toLowerCase() })
  const text = (id: string): Tag => ({ id, svg: null })
  beforeEach(() => {
    tags.byId = Object.fromEntries(
      [
        symbol('Vegan'),
        symbol('Schnell'),
        symbol('Dessert'),
        symbol('Scharf'),
        text('Hauptgericht'),
        text('Salat'),
      ].map((t) => [t.id, t]),
    )
    icons.state = { Vegan: '/vegan.svg', Schnell: '/schnell.svg', Dessert: '/dessert.svg', Scharf: '/scharf.svg' }
  })
  afterEach(() => {
    tags.byId = {}
    icons.state = {}
  })
  const row = () => screen.getByTestId('recipe-tags-row')
  const group = () => screen.getByTestId('recipe-tags')

  it('detailed: a line of its own with every tag in order, symbols without visible text', () => {
    renderRow({ ...base, tags: ['Hauptgericht', 'Vegan', 'Salat', 'Schnell'] })
    const chips = Array.from(row().children) as HTMLElement[]
    expect(chips.map((c) => c.getAttribute('aria-label') ?? c.textContent)).toEqual([
      'Hauptgericht',
      'Vegan',
      'Salat',
      'Schnell',
    ])
    const vegan = chips[1]
    expect(vegan.getAttribute('role')).toBe('img')
    expect(vegan.textContent).toBe('')
    expect(vegan.querySelector('img')?.getAttribute('src')).toBe('/vegan.svg')
    expect(vegan.className).toEqual(expect.stringContaining('h-[18px]'))
    expect(row().className).toContain('lg:hidden')
    expect(row().className).toContain('flex-nowrap')
  })

  it('detailed: no tag line without tags', () => {
    renderRow(base)
    expect(screen.queryByTestId('recipe-tags-row')).toBeNull()
    expect(screen.queryByTestId('recipe-tags')).toBeNull()
  })

  it('detailed: fades the line out only when it overflows', () => {
    const widths = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(300)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200)
    renderRow({ ...base, tags: ['Hauptgericht', 'Salat'] })
    expect(row().className).toContain('mask-image')
    cleanup()
    widths.mockReturnValue(200)
    renderRow({ ...base, tags: ['Hauptgericht', 'Salat'] })
    expect(row().className).not.toContain('mask-image')
  })

  it('detailed from 1024 px: the picked tags on the right, no tag line', () => {
    renderRow({ ...base, tags: ['Vegan', 'Schnell', 'Dessert', 'Scharf', 'Salat'] })
    expect(group().className).toContain('max-lg:hidden')
    expect(Array.from(group().querySelectorAll('[role="img"]')).map((e) => e.getAttribute('aria-label'))).toEqual([
      'Vegan',
      'Schnell',
    ])
    expect(screen.getAllByText('3 weitere Tags')).toHaveLength(1)
  })

  it('compact: symbols and „+n“, or the first text tag and „+n“; nothing without tags', () => {
    renderRow({ ...base, tags: ['Salat', 'Vegan', 'Schnell', 'Dessert'] }, { compact: true })
    expect(Array.from(group().querySelectorAll('[role="img"]')).map((e) => e.getAttribute('aria-label'))).toEqual([
      'Vegan',
      'Schnell',
      'Dessert',
    ])
    expect(screen.getByText('1 weitere Tags').parentElement!.textContent).toBe('+11 weitere Tags')
    expect(screen.queryByTestId('recipe-tags-row')).toBeNull()
    cleanup()

    renderRow({ ...base, tags: ['Hauptgericht', 'Salat'] }, { compact: true })
    expect(group().textContent).toBe('Hauptgericht+11 weitere Tags')
    expect(screen.getByTestId('list-tag-text').parentElement!.className).toContain('max-w-16')
    cleanup()

    renderRow(base, { compact: true })
    expect(screen.queryByTestId('recipe-tags')).toBeNull()
  })

  it('a symbol still loading keeps its empty square; a failed one shows its name', () => {
    icons.state = { Vegan: undefined, Schnell: null }
    renderRow({ ...base, tags: ['Vegan', 'Schnell'] })
    const [loading, failed] = Array.from(row().children) as HTMLElement[]
    expect(loading.getAttribute('aria-label')).toBe('Vegan')
    expect(loading.className).toContain('w-[18px]')
    expect(loading.querySelector('img')).toBeNull()
    expect(failed.textContent).toBe('Schnell')
    expect(failed.getAttribute('data-testid')).toBe('list-tag-text')
  })

  it('the compact name keeps a minimum width and the text chip gives way first', () => {
    renderRow({ ...base, tags: ['Hauptgericht'] }, { compact: true })
    const name = screen.getByText('Shared Dish').closest('.min-w-\\[5\\.5rem\\]') as HTMLElement
    expect(name.parentElement).toBe(screen.getByRole('link'))
    // The chips are items of the row itself, so only the text chip outweighs the name when shrinking.
    const textChip = screen.getByTestId('list-tag-text').parentElement!
    expect(textChip.className).toContain('shrink-[10000]')
    expect(textChip.className).toContain('min-w-7')
    expect(screen.getByTestId('recipe-tags').className).toContain('contents')
  })
})
