import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecipeCategoryChips } from './RecipeCategoryChips'
import type { Recipe, UserCategory } from '../../api/protocol'
import type { CategoriesStatus } from '../../catalog/CatalogProvider'

const catalog = vi.hoisted(() => ({
  value: { list: [] as UserCategory[], status: 'ready' as CategoriesStatus, error: null as Error | null },
}))
vi.mock('../../catalog/CatalogProvider', () => ({
  useCategories: () => ({ ...catalog.value, retry: () => {} }),
  useCurrentUserId: () => 1,
}))
const write = vi.hoisted(() => ({
  addRecipe: vi.fn(() => Promise.resolve()),
  removeRecipe: vi.fn(() => Promise.resolve()),
}))
vi.mock('../../catalog/useCategoryActions', () => ({
  useCategoryActions: () => ({ create: vi.fn(), ...write }),
}))
vi.mock('../../hooks/useIsDesktop', () => ({ useIsDesktop: () => true }))

function category(id: number, name: string, order: number, recipes: number[]): UserCategory {
  return { id, user: 1, name, recipes, order, color: '#e11d48', colorLight: null, colorDark: null }
}

const recipe = { id: 5 } as Recipe

function renderChips() {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/recipes/5']}>
      <Routes>
        <Route path="/recipes/:id" element={<RecipeCategoryChips recipe={recipe} />} />
        <Route path="/categories/:id" element={<p>Kategorie-Seite</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  write.addRecipe.mockClear()
  write.removeRecipe.mockClear()
  catalog.value = { list: [], status: 'ready', error: null }
})

describe('RecipeCategoryChips', () => {
  it('links each of the recipe’s categories, by order, to its list', () => {
    catalog.value.list = [category(2, 'Zwei', 1, [5]), category(1, 'Eins', 0, [5, 6]), category(3, 'Drei', 2, [6])]
    renderChips()
    const links = screen.getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual(['Eins', 'Zwei'])
    expect(links[0].getAttribute('href')).toBe('/categories/1')
    expect(links[0].hasAttribute('data-cat')).toBe(true)
  })

  it('navigates to the category when a chip is tapped', () => {
    catalog.value.list = [category(1, 'Eins', 0, [5])]
    renderChips()
    fireEvent.click(screen.getByRole('link', { name: 'Eins' }))
    screen.getByText('Kategorie-Seite')
  })

  it('shows a pencil labelled "Kategorien" once the recipe sits in a category', () => {
    catalog.value.list = [category(1, 'Eins', 0, [5])]
    renderChips()
    const trigger = screen.getByRole('button', { name: 'Kategorien' })
    expect(trigger.textContent).toBe('Kategorien')
    expect(trigger.hasAttribute('aria-label')).toBe(false)
    expect(trigger.querySelector('.lucide-pencil')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Kategorien ändern' })).toBeNull()
  })

  it('keeps "+ Zu Kategorie hinzufügen" while the recipe sits in no category', () => {
    catalog.value.list = [category(1, 'Eins', 0, [6])]
    renderChips()
    const trigger = screen.getByRole('button', { name: 'Zu Kategorie hinzufügen' })
    expect(trigger.textContent).toBe('Zu Kategorie hinzufügen')
    expect(trigger.querySelector('.lucide-plus')).not.toBeNull()
  })

  it('adds from the "+" trigger', () => {
    catalog.value.list = [category(1, 'Eins', 0, [6])]
    renderChips()
    fireEvent.click(screen.getByRole('button', { name: 'Zu Kategorie hinzufügen' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Kategorien' })).getByRole('checkbox', { name: 'Eins' }))
    expect(write.addRecipe).toHaveBeenCalledWith(1, 5)
  })

  it('removes from the pencil trigger', () => {
    catalog.value.list = [category(1, 'Eins', 0, [5, 6])]
    renderChips()
    fireEvent.click(screen.getByRole('button', { name: 'Kategorien' }))
    const box = within(screen.getByRole('dialog', { name: 'Kategorien' })).getByRole('checkbox', { name: 'Eins' })
    expect((box as HTMLInputElement).checked).toBe(true)
    fireEvent.click(box)
    expect(write.removeRecipe).toHaveBeenCalledWith(1, 5)
  })

  it('shows neither chips nor the add text while the categories load', () => {
    catalog.value = { list: [category(1, 'Eins', 0, [5])], status: 'loading', error: null }
    renderChips()
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    const plus = screen.getByRole('button', { name: 'Kategorien ändern' })
    expect(plus.textContent).toBe('')
    expect(plus.hasAttribute('disabled')).toBe(false)
  })

  it('keeps the "+" icon-only when loading the categories failed', () => {
    catalog.value = { list: [], status: 'error', error: new Error('offline') }
    renderChips()
    expect(screen.getByRole('button', { name: 'Kategorien ändern' }).textContent).toBe('')
  })
})
