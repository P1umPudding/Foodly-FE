// The editor's „Kategorien“ field on a saved recipe (#637): every toggle is written at once, like the detail's chips,
// and only the user's own categories show, also on a recipe someone shared for editing.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CategoryField } from './CategoryField'
import { foodly } from '../../api'
import { setViewport } from '../../test/viewport'
import type { UserCategory } from '../../api/protocol'

const catalog = vi.hoisted(() => ({ list: [] as UserCategory[] }))
vi.mock('../../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: catalog.list, status: 'ready', error: null, retry: () => {} }),
  useCategoryWriter: () => ({
    patch: (change: (list: UserCategory[]) => UserCategory[]) => {
      catalog.list = change(catalog.list)
      return true
    },
    refresh: () => {},
    reorder: async () => {},
  }),
}))

function category(id: number, recipes: number[], name: string): UserCategory {
  return { id, user: 1, name, recipes, order: null, color: '#16a34a', colorLight: null, colorDark: null }
}

// Recipe 5 is shared with the user for editing; these are the user's own categories (another user's never arrive).
const view = () =>
  render(
    <TooltipProvider>
      <CategoryField target={{ kind: 'recipe', recipeId: 5 }} />
    </TooltipProvider>,
  )
const field = () => screen.getByRole('group', { name: 'Kategorien' })

let setRecipes: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  setViewport(1200)
  catalog.list = [category(7, [5], 'Suppen'), category(8, [3], 'Schnell')]
  setRecipes = vi
    .spyOn(foodly, 'setCategoryRecipes')
    .mockImplementation(async (id, recipeIds) => ({ ...catalog.list.find((c) => c.id === id)!, recipes: recipeIds }))
})

afterEach(() => vi.restoreAllMocks())

describe('CategoryField · gespeichertes Rezept', () => {
  it('shows the own categories the recipe sits in, and only the own ones in the panel', () => {
    view()

    expect(within(field()).getByText('Suppen')).toBeTruthy()
    expect(within(field()).queryByText('Schnell')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Kategorie' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  })

  it('ticking and unticking write at once, one PUT per category, never the recipe', async () => {
    const update = vi.spyOn(foodly, 'updateRecipe')
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Kategorie' }))

    fireEvent.click(screen.getByRole('checkbox', { name: 'Schnell' }))
    await waitFor(() => expect(setRecipes).toHaveBeenCalledWith(8, [3, 5]))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Suppen' }))
    await waitFor(() => expect(setRecipes).toHaveBeenCalledWith(7, []))

    expect(setRecipes).toHaveBeenCalledTimes(2)
    expect(update).not.toHaveBeenCalled()
    await waitFor(() => expect(within(field()).getByText('Schnell')).toBeTruthy())
    expect(within(field()).queryByText('Suppen')).toBeNull()
  })

  it('a failed write leaves the category as it was and says so, like the chips', async () => {
    setRecipes.mockRejectedValue(new Error('Server weg'))
    view()

    fireEvent.click(screen.getByRole('button', { name: 'Suppen entfernen' }))

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Server weg')
    expect(within(field()).getByText('Suppen')).toBeTruthy()
    expect(catalog.list.find((c) => c.id === 7)?.recipes).toEqual([5])
  })
})
