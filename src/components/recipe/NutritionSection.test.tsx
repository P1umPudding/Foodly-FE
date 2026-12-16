import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

import { NutritionSection } from './NutritionSection'
import type { Recipe } from '../../api/protocol'

vi.mock('../../catalog/CatalogProvider', async () => {
  const { ingredient } = await import('../../test/ingredients')
  const nutrition = { kcal: 348, fat: 1, carbs: 72, sugar: 0.7, protein: 10, fiber: 4, salt: 0 }
  return { useIngredients: () => ({ byId: { 1: ingredient(1, 'Mehl', { nutritionPer100g: nutrition }) } }) }
})

const ingredient = (id: number, name: string, amount: string | null, unit: string | null) => ({
  id,
  ingredient: { id, name },
  text: null,
  amount,
  amountPrefix: null,
  unit,
})

const recipe: Pick<Recipe, 'sections' | 'sizeNumber' | 'nutrition'> = {
  sizeNumber: 2,
  nutrition: null,
  sections: [
    {
      id: 1,
      name: null,
      steps: [],
      ingredients: [ingredient(1, 'Mehl', '200', 'g'), ingredient(2, 'Vanillezucker', '1', 'Päckchen')],
    },
  ],
}

describe('NutritionSection', () => {
  it('is closed by default and loads the panel on open', async () => {
    render(<NutritionSection recipe={recipe} factor={1} />)
    expect(screen.queryByText('pro Portion')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Nährwerte' }))

    expect(await screen.findByText('pro Portion')).toBeTruthy()
    // 200 g Mehl = 696 kcal for 2 portions (348 kcal per 100 g in the catalog); computed values carry "≈".
    expect(screen.getByText('≈ 348 kcal')).toBeTruthy()
    expect(screen.getByText('≈ 696 kcal')).toBeTruthy()
    expect(screen.getByText(/Ohne 1 Zutat berechnet: Vanillezucker/)).toBeTruthy()
  })

  it('shows the source values with their hint', async () => {
    render(
      <NutritionSection recipe={{ ...recipe, nutrition: { kcal: 300, fat: 10, carbs: 40, protein: 8 } }} factor={2} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nährwerte' }))

    expect(await screen.findByText('Angaben der Quelle.')).toBeTruthy()
    expect(screen.getByText('300 kcal')).toBeTruthy()
    expect(screen.getByText('1200 kcal')).toBeTruthy()
  })

  it('says when nothing can be computed', async () => {
    render(
      <NutritionSection
        recipe={{
          ...recipe,
          sections: [{ ...recipe.sections[0], ingredients: [ingredient(3, 'Gewürz X', '1', null)] }],
        }}
        factor={1}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nährwerte' }))

    expect(await screen.findByText('Keine Nährwerte berechenbar.')).toBeTruthy()
    expect(screen.getByText(/Nicht berechenbar: Gewürz X/)).toBeTruthy()
  })

  it('renders nothing for a recipe without ingredients or source values', () => {
    const { container } = render(
      <NutritionSection recipe={{ ...recipe, sections: [{ ...recipe.sections[0], ingredients: [] }] }} factor={1} />,
    )
    expect(container.innerHTML).toBe('')
  })
})
