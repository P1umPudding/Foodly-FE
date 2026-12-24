import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCoarsePointer } from '../test/viewport'
import { RecipeList } from './RecipeList'
import { foodly } from '../api'

const desktop = vi.hoisted(() => ({ value: true }))
vi.mock('../hooks/useIsDesktop', () => ({ useIsDesktop: () => desktop.value }))

vi.mock('../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useUser: () => undefined,
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useCategories: () => ({ list: [], status: 'ready' }),
}))

function renderList(url = '/recipes?group=0') {
  return render(
    <MemoryRouter useTransitions={false} initialEntries={[url]}>
      <TooltipProvider>
        <RecipeList />
      </TooltipProvider>
    </MemoryRouter>,
  )
}

const searchField = () => screen.getByRole('textbox', { name: 'Rezepte suchen' })
const searchRow = () => screen.getByTestId('search-row')

beforeEach(() => {
  desktop.value = true
  // Loading forever: the controls are what's under test, and they render the same while loading.
  vi.spyOn(foodly, 'searchRecipes').mockImplementation(() => new Promise<never>(() => {}))
})

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

describe('RecipeList controls on desktop', () => {
  it('focuses the search when the page opens, without scrolling', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    renderList()
    // No jest-dom here, so no toHaveFocus(): compare the active element instead.
    expect(document.activeElement).toBe(searchField())
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('lets search, filters and count scroll away with the list (only the site and category headers stick)', () => {
    renderList()
    expect(screen.getByTestId('list-toolbar').className).not.toMatch(/\bsticky\b/)
    expect(document.documentElement.style.getPropertyValue('--list-sticky-top')).toBe('')
  })

  it('leaves the search unfocused when returning to a scrolled list (it is scrolled out of view)', () => {
    sessionStorage.setItem('recipeList:scroll', JSON.stringify({ list: 'group=0', y: 800 }))
    renderList()
    expect(document.activeElement).not.toBe(searchField())
  })

  it('still focuses the search when the saved position belongs to another list', () => {
    sessionStorage.setItem('recipeList:scroll', JSON.stringify({ list: 'cat=3&group=0', y: 800 }))
    renderList()
    expect(document.activeElement).toBe(searchField())
  })

  it('asks for a recipe and shows a magnifier in the search', () => {
    renderList()
    expect(searchField().getAttribute('placeholder')).toBe('Rezept suchen')
    expect(searchRow().querySelector('svg.lucide-search')).toBeTruthy()
  })

  it('has the sort menu and the view toggles, but no direction button or criterion picker', () => {
    renderList()
    screen.getByRole('button', { name: /^Sortieren:/ })
    screen.getByRole('group', { name: 'Ansicht' })
    screen.getByRole('group', { name: 'Gliederung' })
    // The only button next to the search is the sort menu: no separate direction button (the toggles are radios).
    expect(
      within(searchRow())
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Sortieren: Name, A → Z'])
    expect(screen.queryByRole('button', { name: /Sortierrichtung/ })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Sortierkriterium' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sortieren und Ansicht' })).toBeNull()
  })

  it('lines the search, sort button and segments up at 38 px, with a divider before the view', () => {
    renderList()
    // jsdom applies no CSS: check the tokens (segments: 34 px inside the 2 px track).
    expect(searchField().className.split(/\s+/)).toContain('h-[38px]')
    expect(screen.getByRole('button', { name: /^Sortieren:/ }).className.split(/\s+/)).toContain('h-[38px]')
    expect(screen.getByRole('radio', { name: 'Kompakt' }).className.split(/\s+/)).toContain('h-[34px]')
    const divider = within(searchRow()).getByTestId('sort-view-divider')
    expect(divider.previousElementSibling).toBe(screen.getByRole('button', { name: /^Sortieren:/ }))
    expect(divider.nextElementSibling?.contains(screen.getByRole('group', { name: 'Ansicht' }))).toBe(true)
  })
})

describe('RecipeList controls on a tablet', () => {
  it('does not focus the search: the keyboard would cover the list (#639)', () => {
    setCoarsePointer(true)
    renderList()
    expect(document.activeElement).not.toBe(searchField())
    setCoarsePointer(false)
  })
})

describe('RecipeList controls on the phone', () => {
  beforeEach(() => {
    desktop.value = false
  })

  it('does not focus the search', () => {
    renderList()
    expect(document.activeElement).not.toBe(searchField())
  })

  it('puts sort and view behind one button next to the search', () => {
    renderList()
    screen.getByRole('button', { name: 'Sortieren und Ansicht' })
    expect(screen.queryByRole('button', { name: /^Sortieren:/ })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Ansicht' })).toBeNull()
  })

  it('switches the list to tiles as soon as "Kacheln" is picked, sheet still open', async () => {
    renderList()
    await waitFor(() => expect(screen.getAllByTestId('row-skeleton')).toHaveLength(4))

    fireEvent.click(screen.getByRole('button', { name: 'Sortieren und Ansicht' }))
    const sheet = screen.getByRole('dialog', { name: 'Sortieren & Ansicht' })
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Kacheln' }))

    // The modal sheet hides the page from role queries; test ids still reach it.
    await waitFor(() => expect(screen.getAllByTestId('tile-skeleton')).toHaveLength(4))
    expect(screen.queryAllByTestId('row-skeleton')).toHaveLength(0)
    expect(screen.getByRole('dialog', { name: 'Sortieren & Ansicht' })).toBe(sheet)
  })
})
