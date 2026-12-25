// Load states and the page's own controls, against a stand-in catalog. The full flows run in mock mode: Categories.mock.test.tsx.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider, buttonVariants } from '@postxl/ui-components'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Categories } from './Categories'
import type { UserCategory } from '../api/protocol'
import { redTokens } from '../test/redTokens'

const catalog = vi.hoisted(() => ({
  categories: { list: [] as UserCategory[], status: 'ready', error: null as Error | null, retry: vi.fn() },
}))

vi.mock('../catalog/CatalogProvider', () => ({
  useCategories: () => catalog.categories,
  useCurrentUserId: () => 1,
}))
const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../hooks/useOffline', () => ({ useOffline: () => network.offline }))
vi.mock('../catalog/useCategoryActions', () => ({
  useCategoryActions: () => ({
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    reorder: vi.fn().mockResolvedValue(undefined),
  }),
}))

function renderPage() {
  render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false} initialEntries={['/categories']}>
        <Routes>
          <Route path="/categories" element={<Categories />} />
        </Routes>
      </MemoryRouter>
    </TooltipProvider>,
  )
}

beforeEach(() => {
  catalog.categories = { list: [], status: 'ready', error: null, retry: vi.fn() }
  network.offline = false
})

describe('Categories page states', () => {
  it('shows skeleton rows while loading', () => {
    catalog.categories.status = 'loading'
    renderPage()
    expect(screen.getAllByTestId('category-row-skeleton')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Neue Kategorie' })).toBeNull()
  })

  it('offers a retry when loading failed', () => {
    catalog.categories.status = 'error'
    catalog.categories.error = new Error('Server weg')
    renderPage()
    expect(screen.getByText('Kategorien konnten nicht geladen werden')).toBeTruthy()
    expect(screen.getByText('Server weg')).toBeTruthy()
    expect(redTokens(screen.getByRole('alert'))).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(catalog.categories.retry).toHaveBeenCalled()
  })

  it('invites to create the first category when there is none', () => {
    renderPage()
    expect(screen.getByText('Noch keine Kategorien')).toBeTruthy()
    expect(screen.getByText('Leg eine an und sammle darin Rezepte.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Neue Kategorie' }))
    expect(screen.getByRole('heading', { name: 'Neue Kategorie' })).toBeTruthy()
  })

  it('counts one recipe in the singular', () => {
    catalog.categories.list = [
      { id: 3, user: 1, name: 'Suppen', recipes: [7], order: 0, color: '#16a34a', colorLight: null, colorDark: null },
    ]
    renderPage()
    expect(screen.getByText('1 Rezept')).toBeTruthy()
  })

  // #184: with one category there is nothing to sort.
  it('shows no drag grip for a single category', () => {
    catalog.categories.list = [
      { id: 3, user: 1, name: 'Suppen', recipes: [7], order: 0, color: '#16a34a', colorLight: null, colorDark: null },
    ]
    renderPage()
    expect(screen.queryByTestId('category-grip')).toBeNull()
  })

  it('shows a drag grip on every row from two categories on', () => {
    catalog.categories.list = [
      { id: 3, user: 1, name: 'Suppen', recipes: [], order: 0, color: '#16a34a', colorLight: null, colorDark: null },
      { id: 4, user: 1, name: 'Salate', recipes: [], order: 1, color: '#16a34a', colorLight: null, colorDark: null },
    ]
    renderPage()
    const grips = screen.getAllByTestId('category-grip')
    expect(grips).toHaveLength(2)
    expect(grips.every((g) => g.getAttribute('aria-hidden') === 'true')).toBe(true)
  })

  // #243: the mockup's `btn sm` — outline, small. Every own token of that variant, so a wrong size fails too (gap-*
  // is merged away by the button's gap-1.5).
  it('makes „Neue Kategorie“ a small outline button', () => {
    catalog.categories.list = [
      { id: 3, user: 1, name: 'Suppen', recipes: [7], order: 0, color: '#16a34a', colorLight: null, colorDark: null },
    ]
    renderPage()
    const expected = buttonVariants({ variant: 'outline', size: 'sm' })
      .split(' ')
      .filter((c) => c && !c.startsWith('gap-'))
    const defaultSize = buttonVariants({ variant: 'outline' }).split(' ')
    expect(expected.some((c) => !defaultSize.includes(c))).toBe(true)
    const button = screen.getByRole('button', { name: 'Neue Kategorie' })
    expect(button.className.split(' ')).toEqual(expect.arrayContaining(expected))
  })

  // #219: touch grows „Neue Kategorie“ and the name link to 40 px. The link keeps truncate, so its tap area comes
  // from padding inside the clip, never from an ::after the clip would cut off.
  it('gives „Neue Kategorie“ and the category link a 40 px tap area on touch', () => {
    catalog.categories.list = [
      { id: 3, user: 1, name: 'Suppen', recipes: [7], order: 0, color: '#16a34a', colorLight: null, colorDark: null },
    ]
    renderPage()
    expect(screen.getByRole('button', { name: 'Neue Kategorie' }).className.split(' ')).toContain('touch:h-10')
    const link = screen.getByRole('link', { name: 'Suppen' })
    expect(link.className.split(' ')).toEqual(expect.arrayContaining(['truncate', 'touch:py-2.5', 'touch:-my-2.5']))
    expect(link.className).not.toContain('after:')
  })

  it('has no back button of its own (the shell header has it)', () => {
    renderPage()
    expect(screen.queryByRole('link', { name: /Zurück/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Zurück/ })).toBeNull()
  })

  describe('move items', () => {
    const category = (id: number, name: string, order: number): UserCategory => ({
      id,
      user: 1,
      name,
      recipes: [],
      order,
      color: '#16a34a',
      colorLight: null,
      colorDark: null,
    })
    const itemsFor = async (name: string) => {
      fireEvent.keyDown(screen.getByRole('button', { name: `Aktionen für „${name}“` }), { key: 'Enter' })
      const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent)
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
      return items
    }

    it('leaves out „Nach oben“ on the first row and „Nach unten“ on the last', async () => {
      catalog.categories.list = [category(1, 'Erste', 0), category(2, 'Mitte', 1), category(3, 'Letzte', 2)]
      renderPage()
      expect(await itemsFor('Erste')).toEqual(['Bearbeiten', 'Teilen', 'Nach unten', 'Löschen'])
      expect(await itemsFor('Mitte')).toEqual(['Bearbeiten', 'Teilen', 'Nach oben', 'Nach unten', 'Löschen'])
      expect(await itemsFor('Letzte')).toEqual(['Bearbeiten', 'Teilen', 'Nach oben', 'Löschen'])
    })

    it('offers no move with a single category', async () => {
      catalog.categories.list = [category(1, 'Einzige', 0)]
      renderPage()
      expect(await itemsFor('Einzige')).toEqual(['Bearbeiten', 'Teilen', 'Löschen'])
    })
  })

  describe('offline (#452)', () => {
    const category = (id: number, name: string, order: number): UserCategory => ({
      id,
      user: 1,
      name,
      recipes: [],
      order,
      color: '#16a34a',
      colorLight: null,
      colorDark: null,
    })

    it('blocks creating, editing, sorting and deleting with a hint', async () => {
      network.offline = true
      catalog.categories.list = [category(1, 'Erste', 0), category(2, 'Zweite', 1)]
      renderPage()
      const create = screen.getByRole('button', { name: 'Neue Kategorie' })
      expect(create.getAttribute('aria-disabled')).toBe('true')
      expect(document.getElementById(create.getAttribute('aria-describedby')!)?.textContent).toBe(
        'Kategorien anlegen, bearbeiten, teilen, sortieren und löschen ist offline nicht möglich.',
      )
      fireEvent.click(create)
      expect(screen.queryByLabelText('Name')).toBeNull()
      expect(screen.queryByTestId('category-grip')).toBeNull()

      fireEvent.keyDown(screen.getByRole('button', { name: 'Aktionen für „Erste“' }), { key: 'Enter' })
      const items = await screen.findAllByRole('menuitem')
      expect(items.map((item) => [item.textContent, item.getAttribute('aria-disabled')])).toEqual([
        ['Bearbeiten', 'true'],
        ['Teilen', 'true'],
        ['Nach unten', 'true'],
        ['Löschen', 'true'],
      ])
    })

    it('online, nothing is blocked', () => {
      catalog.categories.list = [category(1, 'Erste', 0), category(2, 'Zweite', 1)]
      renderPage()
      expect(screen.getByRole('button', { name: 'Neue Kategorie' }).hasAttribute('aria-disabled')).toBe(false)
      expect(screen.queryByText(/offline nicht möglich/)).toBeNull()
      expect(screen.getAllByTestId('category-grip')).toHaveLength(2)
    })
  })
})
