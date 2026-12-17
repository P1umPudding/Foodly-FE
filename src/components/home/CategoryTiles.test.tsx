import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CategoryTiles } from './CategoryTiles'
import { HomeSectionsProvider, NothingToShow } from './HomeSections'
import type { UserCategory } from '../../api/protocol'
import { setViewport } from '../../test/viewport'

const catalog = vi.hoisted(() => ({
  categories: { list: [] as UserCategory[], status: 'ready', error: null as Error | null, retry: vi.fn() },
}))

vi.mock('../../catalog/CatalogProvider', () => ({ useCategories: () => catalog.categories }))

const category = (id: number, name: string, order: number | null, recipes: number[]): UserCategory => ({
  id,
  user: 1,
  name,
  recipes,
  order,
  color: '#3b82f6',
  colorLight: null,
  colorDark: null,
})

function renderTiles() {
  render(
    <MemoryRouter useTransitions={false}>
      <HomeSectionsProvider>
        <CategoryTiles />
        <NothingToShow />
      </HomeSectionsProvider>
    </MemoryRouter>,
  )
}

const nothingToShow = 'Hier erscheinen deine Kategorien und die zuletzt bearbeiteten Rezepte.'

beforeEach(() => {
  catalog.categories = { list: [], status: 'ready', error: null, retry: vi.fn() }
})

describe('CategoryTiles', () => {
  it('shows the categories in `order` with name and count, each linking to its page', () => {
    catalog.categories.list = [
      category(7, 'Backen', 2, [1, 2, 3]),
      category(3, 'Favoriten', 0, [4]),
      category(5, 'Schnelle Küche', 1, []),
    ]
    renderTiles()
    const links = within(screen.getByRole('list')).getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/categories/3', '/categories/5', '/categories/7'])
    screen.getByRole('link', { name: 'Favoriten, 1 Rezept' })
    screen.getByRole('link', { name: 'Schnelle Küche, 0 Rezepte' })
    const backen = screen.getByRole('link', { name: 'Backen, 3 Rezepte' })
    // Tinted only through categoryColorVars.
    expect(backen.hasAttribute('data-cat')).toBe(true)
    expect(backen.getAttribute('style')).toContain('--cat-soft-l')
    expect(screen.queryByText(nothingToShow)).toBeNull()
  })

  it('draws tiles and their marks without a border, the mark showing the initial', () => {
    catalog.categories.list = [category(1, 'Favoriten', 0, [4])]
    renderTiles()
    const tile = screen.getByRole('link', { name: 'Favoriten, 1 Rezept' })
    const mark = tile.querySelector('span[data-cat]')
    expect(mark?.textContent).toBe('F')
    for (const el of [tile, mark]) expect(el?.className).not.toMatch(/(^|\s|:)border(-|\s|$)/)
  })

  // jsdom has no layout, so pin the #299 cause: the absolute sr-only counts need a relative ancestor inside the grid.
  it('keeps the screen-reader counts inside the grid, which no longer scrolls sideways (#631)', () => {
    catalog.categories.list = [
      category(1, 'Favoriten', 0, [4]),
      category(2, 'Backen', 1, [1, 2, 3]),
      category(3, 'Brot', 2, []),
    ]
    renderTiles()
    const grid = screen.getByRole('list')
    const classes = grid.className.split(' ')
    expect(classes).toContain('phone:grid-cols-2')
    expect(classes.filter((c) => /overflow-x|flex|-mx-/.test(c))).toEqual([])
    const counts = grid.querySelectorAll('.sr-only')
    expect(counts).toHaveLength(3)
    for (const count of counts)
      expect(grid.contains(count.parentElement?.closest('.relative, .sticky') ?? null)).toBe(true)
  })

  it('links "Verwalten" to the categories page', () => {
    catalog.categories.list = [category(1, 'Favoriten', 0, [])]
    renderTiles()
    expect(screen.getByRole('link', { name: 'Verwalten' }).getAttribute('href')).toBe('/categories')
  })

  it('hides itself without categories, leaving the "nothing to show" card', () => {
    renderTiles()
    expect(screen.queryByRole('heading', { name: 'Kategorien' })).toBeNull()
    screen.getByText(nothingToShow)
  })

  it('shows four tile skeletons while loading', () => {
    catalog.categories.status = 'loading'
    renderTiles()
    screen.getByRole('heading', { name: 'Kategorien' })
    expect(screen.getAllByTestId('category-tile-skeleton')).toHaveLength(4)
    expect(screen.queryByText(nothingToShow)).toBeNull()
  })

  it('shows a retry alert on error', () => {
    catalog.categories.status = 'error'
    catalog.categories.error = new Error('Server weg')
    renderTiles()
    screen.getByText('„Kategorien“ konnte nicht geladen werden')
    screen.getByText('Server weg')
    expect(screen.queryByRole('link')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(catalog.categories.retry).toHaveBeenCalledOnce()
  })
})

// Nine categories, given in reverse so the order must come from `order`.
const nine = () => Array.from({ length: 9 }, (_, i) => category(100 + i, `Kategorie ${i + 1}`, i, [])).reverse()
const tileNames = () =>
  within(screen.getByRole('list'))
    .queryAllByRole('link')
    .map((l) => l.querySelector('.truncate')?.textContent)

describe('CategoryTiles on the phone (#631)', () => {
  beforeEach(() => setViewport(390))
  afterEach(() => setViewport(1024))

  it.each([4, 6])('shows all %i categories without „+N“', (n) => {
    catalog.categories.list = nine().slice(9 - n)
    renderTiles()
    expect(within(screen.getByRole('list')).getAllByRole('link')).toHaveLength(n)
    expect(screen.queryByRole('button', { name: /weitere Kategorien/ })).toBeNull()
  })

  it('folds from 7 on: 5 plus „+2 weitere“', () => {
    catalog.categories.list = nine().slice(2)
    renderTiles()
    expect(tileNames()).toHaveLength(5)
    screen.getByRole('button', { name: '2 weitere Kategorien anzeigen' })
  })

  it('shows 5 of 9 plus „+4 weitere“, unfolds all and folds back, moving the focus', async () => {
    catalog.categories.list = nine()
    renderTiles()
    expect(tileNames()).toEqual(['Kategorie 1', 'Kategorie 2', 'Kategorie 3', 'Kategorie 4', 'Kategorie 5'])
    const more = screen.getByRole('button', { name: '4 weitere Kategorien anzeigen' })
    expect(more.textContent).toBe('+4 weitere')
    expect(more.getAttribute('aria-expanded')).toBe('false')
    expect(more.closest('ul')).toBe(screen.getByRole('list'))
    // Neutral, no category colour.
    expect(more.hasAttribute('data-cat')).toBe(false)
    expect(more.className).not.toContain('bg-cat')

    fireEvent.click(more)
    expect(tileNames()).toEqual(Array.from({ length: 9 }, (_, i) => `Kategorie ${i + 1}`))
    expect(screen.queryByRole('button', { name: /weitere Kategorien/ })).toBeNull()
    const less = screen.getByRole('button', { name: 'Weniger Kategorien anzeigen' })
    expect(less.textContent).toBe('Weniger anzeigen')
    expect(less.getAttribute('aria-expanded')).toBe('true')
    await waitFor(() => expect(document.activeElement?.querySelector('.truncate')?.textContent).toBe('Kategorie 6'))

    fireEvent.click(less)
    expect(tileNames()).toHaveLength(5)
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '4 weitere Kategorien anzeigen' })),
    )
  })

  it('shows four skeletons in the same 2-column grid', () => {
    catalog.categories.status = 'loading'
    renderTiles()
    const skeletons = screen.getAllByTestId('category-tile-skeleton')
    expect(skeletons).toHaveLength(4)
    expect(skeletons[0].parentElement?.className.split(' ')).toContain('phone:grid-cols-2')
  })
})

describe('CategoryTiles on the desktop', () => {
  it('shows all categories, no „+N“', () => {
    catalog.categories.list = nine()
    renderTiles()
    expect(tileNames()).toHaveLength(9)
    expect(screen.queryByRole('button', { name: /weitere Kategorien/ })).toBeNull()
  })
})
