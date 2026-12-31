import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { foodly } from '../../api'
import { DayNutrition } from './DayNutrition'
import { PlanRecipesProvider } from '../../planner/planRecipes'
import type { MealPlanEntry, Recipe, RecipeId } from '../../api/protocol'

vi.mock('../../catalog/CatalogProvider', async () => {
  const { ingredient } = await import('../../test/ingredients')
  const none = { saturatedFat: null, sugar: null, fiber: null, salt: null }
  const byId = {
    1: ingredient(1, 'Linse', { nutritionPer100g: { ...none, kcal: 500, fat: 10, carbs: 60, protein: 20 } }),
    2: ingredient(2, 'Salat', { nutritionPer100g: { ...none, kcal: 300, fat: 5, carbs: 30, protein: 10, sugar: 4 } }),
  }
  return { useIngredients: () => ({ byId, list: [], status: 'ready', retry: () => {} }) }
})

// The row loads once it is on screen: let every observed element intersect at once.
class OnScreen {
  constructor(private readonly cb: IntersectionObserverCallback) {}
  observe(el: Element) {
    this.cb(
      [{ isIntersecting: true, target: el } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    )
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}
const realObserver = globalThis.IntersectionObserver
beforeEach(() => {
  globalThis.IntersectionObserver = OnScreen as unknown as typeof IntersectionObserver
})
afterEach(() => {
  globalThis.IntersectionObserver = realObserver
  vi.restoreAllMocks()
})

let nextId = 1
const entry = (over: Partial<MealPlanEntry>): MealPlanEntry => ({
  id: nextId++,
  groupId: null,
  date: '2026-12-21',
  slotId: 3,
  meal: 'dinner',
  position: 0,
  servings: null,
  text: null,
  createdBy: 1,
  recipe: null,
  ...over,
})
const planned = (id: RecipeId, name: string, servings: number | null) =>
  entry({ recipe: { id, name, mainImage: null }, servings })
const grams = (id: number, amount: string) => ({ id, ingredient: { id, name: 'x' }, amount, unit: 'g' })
// Per portion what the catalog says per 100 g.
const RECIPES: Record<number, Recipe> = {
  1: {
    id: 1,
    name: 'Linsensuppe',
    sizeNumber: 4,
    sections: [{ id: 1, name: null, steps: [], ingredients: [grams(1, '400')] }],
  },
  2: {
    id: 2,
    name: 'Salat',
    sizeNumber: 2,
    sections: [{ id: 1, name: null, steps: [], ingredients: [grams(2, '200')] }],
  },
} as unknown as Record<number, Recipe>

function stubRecipes(failing: RecipeId[] = []) {
  return vi.spyOn(foodly, 'getRecipe').mockImplementation(async (id) => {
    if (failing.includes(id)) throw new Error('offline')
    return RECIPES[id]
  })
}

const summary = () => screen.getByRole('button', { name: /^Nährwerte: ca\./ })

describe('DayNutrition', () => {
  it('shows per person and total, and opens into the recipe page’s table', async () => {
    stubRecipes()
    render(<DayNutrition entries={[planned(1, 'Linsensuppe', 2), planned(2, 'Salat', 4)]} />)
    expect(await screen.findByText('Nährwerte: ca. 800 kcal pro Person · 2.200 kcal gesamt')).toBeTruthy()
    fireEvent.click(summary())
    const table = within(await screen.findByRole('table'))
    expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Nährwert', 'pro Person', 'gesamt'])
    expect(table.getAllByRole('rowheader').map((h) => h.textContent)).toEqual([
      'Energie',
      'Fett',
      'Kohlenhydrate',
      'davon Zucker',
      'Eiweiß',
    ])
    expect(table.getByRole('row', { name: /Energie/ }).textContent).toContain('2200 kcal')
  })

  it('leaves „Überlegungen“ out, and shows nothing when there is nothing else (#846)', async () => {
    const get = stubRecipes()
    const loose = { ...planned(2, 'Salat', 4), slotId: null }
    const { rerender, container } = render(<DayNutrition entries={[planned(1, 'Linsensuppe', 2), loose]} />)
    await screen.findByText('Nährwerte: ca. 500 kcal pro Person · 1.000 kcal gesamt')
    expect(get).toHaveBeenCalledTimes(1)
    rerender(<DayNutrition entries={[loose]} />)
    expect(container.textContent).toBe('')
  })

  it('updates the total when an entry’s servings change, without loading again', async () => {
    const getRecipe = stubRecipes()
    const { rerender } = render(<DayNutrition entries={[planned(1, 'Linsensuppe', 2)]} />)
    await screen.findByText('Nährwerte: ca. 500 kcal pro Person · 1.000 kcal gesamt')
    rerender(<DayNutrition entries={[{ ...planned(1, 'Linsensuppe', 3), id: 99 }]} />)
    screen.getByText('Nährwerte: ca. 500 kcal pro Person · 1.500 kcal gesamt')
    expect(getRecipe).toHaveBeenCalledTimes(1)
  })

  it('loads each recipe once per planner view, however many days name it', async () => {
    const getRecipe = stubRecipes()
    render(
      <PlanRecipesProvider>
        <DayNutrition entries={[planned(1, 'Linsensuppe', 2), planned(1, 'Linsensuppe', 1)]} />
        <DayNutrition entries={[planned(1, 'Linsensuppe', 4), planned(2, 'Salat', 2)]} />
      </PlanRecipesProvider>,
    )
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Nährwerte: ca\./ })).toHaveLength(2))
    expect(getRecipe.mock.calls.map(([id]) => id).sort()).toEqual([1, 2])
  })

  it('names what is left out: free text, no access, a recipe that didn’t load', async () => {
    stubRecipes([2])
    render(
      <DayNutrition
        entries={[
          planned(1, 'Linsensuppe', 2),
          entry({ text: 'Pizza vom Italiener' }),
          entry({ recipe: { id: 9, name: null, mainImage: null } }),
          planned(2, 'Salat', 2),
        ]}
      />,
    )
    fireEvent.click(await screen.findByRole('button', { name: /^Nährwerte: ca\. 500 kcal pro Person/ }))
    expect(await screen.findByText('Ohne: Pizza vom Italiener, Kein Zugriff, Salat (nicht geladen)')).toBeTruthy()
  })

  it('says „nicht verfügbar“ when no recipe loads', async () => {
    stubRecipes([1])
    render(<DayNutrition entries={[planned(1, 'Linsensuppe', 2)]} />)
    expect(await screen.findByText('Nährwerte nicht verfügbar')).toBeTruthy()
  })

  it('shows nothing for a day without recipe entries', () => {
    const getRecipe = stubRecipes()
    const { container } = render(
      <DayNutrition
        entries={[entry({ text: 'Essen gehen' }), entry({ recipe: { id: 9, name: null, mainImage: null } })]}
      />,
    )
    expect(container.textContent).toBe('')
    expect(getRecipe).not.toHaveBeenCalled()
  })

  it('loads once a recipe is planned on a day that had none', async () => {
    const getRecipe = stubRecipes()
    const { rerender } = render(<DayNutrition entries={[entry({ text: 'Reste' })]} />)
    expect(getRecipe).not.toHaveBeenCalled()
    rerender(<DayNutrition entries={[entry({ text: 'Reste' }), planned(1, 'Linsensuppe', 2)]} />)
    expect(await screen.findByText('Nährwerte: ca. 500 kcal pro Person · 1.000 kcal gesamt')).toBeTruthy()
    expect(getRecipe).toHaveBeenCalledTimes(1)
  })

  it('holds its place while the recipes load', () => {
    vi.spyOn(foodly, 'getRecipe').mockReturnValue(new Promise(() => {}))
    render(<DayNutrition entries={[planned(1, 'Linsensuppe', 2)]} />)
    expect(screen.getByText('Nährwerte …').getAttribute('aria-busy')).toBe('true')
  })
})
